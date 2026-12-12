"""Per-project source workspaces: validated file writes, git history, manifests and delivery packages.

Workspaces live outside backend/ on purpose: `uvicorn --reload` watches backend/ and would restart mid-job when
agents write .py files.
"""
from __future__ import annotations

import hashlib
import re
import shutil
import subprocess
import uuid
import zipfile
from pathlib import Path

from app.core.config import get_settings

REPO_ROOT = Path(__file__).resolve().parents[3]
IGNORED_DIRS = {"node_modules", ".venv", ".git", "dist", "__pycache__", ".pytest_cache", "test-results",
                "playwright-report", "reports"}
# Changing a dependency manifest needs a new INSTALL_DEPENDENCIES approval, so reviewers/fixers may not touch them.
DEPENDENCY_MANIFESTS = {"backend/requirements.txt", "frontend/package.json", "frontend/package-lock.json"}
# Generated output is source text only: never binaries, executables or scripts the host would run on double-click.
BLOCKED_EXTENSIONS = {".exe", ".dll", ".so", ".dylib", ".bat", ".cmd", ".com", ".ps1", ".psm1", ".vbs", ".vbe",
                      ".js.lnk", ".lnk", ".scr", ".msi", ".msp", ".jar", ".reg", ".hta", ".cpl", ".pif", ".wsf"}
MAX_FILES_PER_WRITE = 400
MAX_FILE_BYTES = 1_000_000
MAX_PATH_LEN = 240
DEFAULT_GITIGNORE = ("node_modules/\n.venv/\n__pycache__/\n*.db\ndist/\ntest-results/\nplaywright-report/\n"
                     ".pytest_cache/\nreports/\n.env\n")


class WorkspaceError(ValueError):
    pass


def root() -> Path:
    configured = get_settings().factory_workspace_root
    path = Path(configured).resolve() if configured else REPO_ROOT / "factory-workspaces"
    path.mkdir(parents=True, exist_ok=True)
    return path


def project_dir(project_id: uuid.UUID) -> Path:
    path = root() / f"project-{uuid.UUID(str(project_id)).hex}"
    path.mkdir(parents=True, exist_ok=True)
    gi = path / ".gitignore"
    if not gi.exists():
        gi.write_text(DEFAULT_GITIGNORE, encoding="utf-8")
    return path


def safe_path(base: Path, rel: str) -> Path:
    rel = rel.replace("\\", "/").strip()
    parts = rel.split("/")
    if (not rel or len(rel) > MAX_PATH_LEN or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel)
            or any(p in ("", ".", "..") for p in parts) or any(p.lower() == ".git" for p in parts)
            or any(p in IGNORED_DIRS for p in parts[:-1]) or any(c in rel for c in '<>:"|?*\x00')):
        raise WorkspaceError(f"Refusing unsafe path: {rel!r}")
    if any(rel.lower().endswith(ext) for ext in BLOCKED_EXTENSIONS):
        raise WorkspaceError(f"Refusing executable/binary file type: {rel!r}")
    target = (base / rel).resolve()
    if not target.is_relative_to(base.resolve()):
        raise WorkspaceError(f"Path escapes workspace: {rel!r}")
    return target


def validate_files(files) -> None:
    """Check a whole change before writing any of it (all-or-nothing)."""
    files = list(files)
    if len(files) > MAX_FILES_PER_WRITE:
        raise WorkspaceError(f"Too many files in one change ({len(files)}).")
    probe = Path("/__probe__").resolve()
    for f in files:
        if len(f.content.encode("utf-8")) > MAX_FILE_BYTES:
            raise WorkspaceError(f"File too large: {f.path}")
        safe_path(probe, f.path)


def write_files(project_id: uuid.UUID, files, *, forbid: set[str] = frozenset()) -> list[str]:
    files = [f for f in files if f.path.replace("\\", "/").strip() not in forbid]
    validate_files(files)
    base = project_dir(project_id)
    written = []
    for f in files:
        rel = f.path.replace("\\", "/").strip()
        target = safe_path(base, rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f.content, encoding="utf-8", newline="\n")
        written.append(rel)
    return written


def iter_source(project_id: uuid.UUID):
    base = project_dir(project_id)
    for p in sorted(base.rglob("*")):
        rel = p.relative_to(base)
        if p.is_file() and not any(part in IGNORED_DIRS for part in rel.parts) and not p.name.endswith(".db"):
            yield rel.as_posix(), p


def read_files(project_id: uuid.UUID) -> dict[str, str]:
    out = {}
    for rel, p in iter_source(project_id):
        if rel == ".gitignore" and p.read_text(encoding="utf-8", errors="replace") == DEFAULT_GITIGNORE:
            continue
        try:
            out[rel] = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
    return out


def read_file(project_id: uuid.UUID, rel: str) -> str:
    target = safe_path(project_dir(project_id), rel)
    if not target.is_file():
        raise FileNotFoundError(rel)
    return target.read_text(encoding="utf-8", errors="replace")


def manifest(project_id: uuid.UUID) -> dict:
    files = []
    for rel, p in iter_source(project_id):
        data = p.read_bytes()
        files.append({"path": rel, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)})
    return {"commit": git_head(project_id), "files": files}


# ----------------------------------------------------------------------------- git (fixed commands only)
def _git(project_id: uuid.UUID, *args: str) -> subprocess.CompletedProcess | None:
    git = shutil.which("git")
    if not git:
        return None
    return subprocess.run([git, *args], cwd=project_dir(project_id), capture_output=True, text=True, timeout=120)


def git_commit(project_id: uuid.UUID, message: str) -> str:
    """Commit the workspace. Returns the commit sha, or '' if git is unavailable or the commit failed."""
    base = project_dir(project_id)
    if not (base / ".git").exists():
        r = _git(project_id, "init", "-q", "-b", "main")
        if r is None or r.returncode != 0:
            return ""
    _git(project_id, "add", "-A")
    r = _git(project_id, "-c", "user.name=NOVA Software Factory", "-c", "user.email=factory@localhost",
             "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false",
             "commit", "-q", "--allow-empty", "-m", message)
    if r is None or r.returncode != 0:
        return ""
    return git_head(project_id)


def git_head(project_id: uuid.UUID) -> str:
    if not (project_dir(project_id) / ".git").exists():
        return ""
    r = _git(project_id, "rev-parse", "HEAD")
    return r.stdout.strip() if r is not None and r.returncode == 0 else ""


def git_log(project_id: uuid.UUID, limit: int = 30) -> list[dict]:
    if not (project_dir(project_id) / ".git").exists():
        return []
    r = _git(project_id, "log", f"-{limit}", "--pretty=format:%H%x1f%s%x1f%cI")
    if r is None or r.returncode != 0:
        return []
    return [dict(zip(("sha", "message", "date"), line.split("\x1f"))) for line in r.stdout.splitlines() if line]


# ----------------------------------------------------------------------------- delivery
def deliveries_dir() -> Path:
    path = root() / "deliveries"
    path.mkdir(parents=True, exist_ok=True)
    return path


def package(project_id: uuid.UUID, version: int, extra: dict[str, str]) -> Path:
    target = deliveries_dir() / f"project-{uuid.UUID(str(project_id)).hex}-delivery-v{version}.zip"
    base = project_dir(project_id)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel, p in iter_source(project_id):
            zf.write(p, f"source/{rel}")
        reports = base / "reports"
        if reports.is_dir():
            for p in reports.rglob("*"):
                if p.is_file():
                    zf.write(p, f"reports/{p.relative_to(reports).as_posix()}")
        for name, content in extra.items():
            zf.writestr(name, content)
    return target


def remove_project(project_id: uuid.UUID) -> None:
    base = root() / f"project-{uuid.UUID(str(project_id)).hex}"
    if base.is_dir() and base.resolve().is_relative_to(root()):
        shutil.rmtree(base, ignore_errors=True)
