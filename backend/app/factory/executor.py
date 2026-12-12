"""Execution sandbox adapters.

Generated code is never executed through an arbitrary command endpoint, and no agent can choose a command.
QA runs a *fixed* list of steps (create venv, install, test, build) chosen here, through one of:

* DisabledExecutor - default; nothing runs. The test report says "NOT_EXECUTED" (never "passed").
* DockerExecutor   - each step in a disposable container: only the project workspace is mounted, all Linux
                     capabilities dropped, no-new-privileges, CPU/memory/pid limits, read-only root filesystem
                     with a tmpfs /tmp, and network only for dependency installation.
* LocalExecutor    - development only (refused in production): runs on this machine with a scrubbed
                     environment (no secrets) and timeouts. Windows Smart App Control / Defender policies apply
                     as usual; the factory never tries to bypass them.
"""
from __future__ import annotations

import os
import shutil
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

from app.core.config import get_settings

ENV_ALLOWLIST = {"PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "HOME",
                 "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA",
                 "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "LANG", "LC_ALL", "HOMEDRIVE", "HOMEPATH"}
OUTPUT_LIMIT = 60_000


@dataclass
class Step:
    name: str
    toolchain: str          # python | node
    cwd: str                # relative to workspace
    command: list[str]      # tokens {python} {venv_python} {npm} {npx} are resolved by the executor
    network: bool = False
    env: dict | None = None


@dataclass
class StepResult:
    name: str
    command: str
    status: str             # passed | failed | error | skipped
    exit_code: int | None
    duration_s: float
    output: str


class Executor:
    name = "base"

    def available(self) -> tuple[bool, str]:
        raise NotImplementedError

    def run(self, step: Step, workspace: Path, timeout: int) -> StepResult:
        raise NotImplementedError


class DisabledExecutor(Executor):
    name = "disabled"

    def available(self):
        return False, ("Code execution is disabled (FACTORY_EXECUTION_MODE=disabled). Tests were generated but NOT run. "
                       "Install Docker Desktop and set FACTORY_EXECUTION_MODE=docker in backend/.env to run them.")

    def run(self, step, workspace, timeout):
        return StepResult(step.name, " ".join(step.command), "skipped", None, 0, "execution disabled")


def _tail(text: str) -> str:
    return text if len(text) <= OUTPUT_LIMIT else "…(truncated)…\n" + text[-OUTPUT_LIMIT:]


def _run_process(cmd: list[str], cwd: Path, env: dict, timeout: int) -> tuple[int | None, str, bool]:
    kwargs: dict = {}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", **kwargs)
    try:
        out, _ = proc.communicate(timeout=timeout)
        return proc.returncode, out, False
    except subprocess.TimeoutExpired:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True)
        else:
            os.killpg(proc.pid, signal.SIGKILL)
        out, _ = proc.communicate()
        return None, out, True


class LocalExecutor(Executor):
    name = "local"

    def available(self):
        if get_settings().is_production:
            return False, "The local executor is not allowed in production."
        missing = [t for t in ("npm",) if not shutil.which(t)]
        if missing:
            return True, f"Local executor (development only); missing tools: {', '.join(missing)}."
        return True, "Local executor active: generated code runs on this machine (development only)."

    def resolve(self, token: str) -> str:
        win = os.name == "nt"
        return {
            "{python}": sys.executable,
            "{venv_python}": str(Path(".venv") / ("Scripts/python.exe" if win else "bin/python")),
            "{npm}": shutil.which("npm") or "npm",
            "{npx}": shutil.which("npx") or "npx",
            "{e2e_backend}": (r".venv\Scripts\python.exe" if win else ".venv/bin/python") + " -m uvicorn app.main:app --port 8000",
        }.get(token, token)

    def run(self, step, workspace, timeout):
        cwd = (workspace / step.cwd).resolve()
        if not cwd.is_relative_to(workspace.resolve()):
            return StepResult(step.name, " ".join(step.command), "error", None, 0, "Working directory escapes workspace.")
        cmd = [self.resolve(c) for c in step.command]
        if cmd and cmd[0].startswith(".venv"):
            cmd[0] = str(cwd / cmd[0])
        env = {k: v for k, v in os.environ.items() if k.upper() in ENV_ALLOWLIST}
        env.update({"CI": "1", "PIP_DISABLE_PIP_VERSION_CHECK": "1", "PYTHONUTF8": "1"})
        env.update({k: self.resolve(v) for k, v in (step.env or {}).items()})
        start = time.monotonic()
        try:
            code, out, timed_out = _run_process(cmd, cwd, env, timeout)
        except (FileNotFoundError, PermissionError, OSError) as e:
            # e.g. a tool blocked by Windows Smart App Control: report it, never work around it.
            return StepResult(step.name, " ".join(cmd), "error", None, 0, f"Could not start the tool: {e}")
        status = "error" if timed_out else ("passed" if code == 0 else "failed")
        if timed_out:
            out += f"\n[timed out after {timeout}s]"
        return StepResult(step.name, " ".join(step.command), status, code, round(time.monotonic() - start, 1), _tail(out))


class DockerExecutor(Executor):
    name = "docker"
    IMAGES = {"python": "python:3.11-slim", "node": "node:20-bookworm"}

    def available(self):
        docker = shutil.which("docker")
        if not docker:
            return False, "FACTORY_EXECUTION_MODE=docker but Docker is not installed or not on PATH. Tests were NOT run."
        r = subprocess.run([docker, "info", "--format", "{{.ServerVersion}}"], capture_output=True, text=True)
        if r.returncode != 0:
            return False, "Docker is installed but the Docker engine is not running. Tests were NOT run."
        return True, f"Docker sandbox (engine {r.stdout.strip()})."

    def command(self, step: Step, workspace: Path) -> list[str]:
        token = {"{python}": "python", "{venv_python}": ".venv/bin/python", "{npm}": "npm", "{npx}": "npx"}
        cmd = [token.get(c, c) for c in step.command]
        env = {k: token.get(v, v) for k, v in (step.env or {}).items()}
        docker = [shutil.which("docker") or "docker", "run", "--rm",
                  "--network", "bridge" if step.network else "none",
                  "--memory", "2g", "--cpus", "2", "--pids-limit", "512",
                  "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                  "--read-only", "--tmpfs", "/tmp:rw,size=512m",
                  "-e", "HOME=/tmp", "-e", "npm_config_cache=/tmp/.npm", "-e", "PIP_CACHE_DIR=/tmp/.pip",
                  "-v", f"{workspace.resolve()}:/work", "-w", f"/work/{step.cwd}"]
        if hasattr(os, "getuid"):
            docker += ["--user", f"{os.getuid()}:{os.getgid()}"]
        for k, v in {"CI": "1", "PIP_DISABLE_PIP_VERSION_CHECK": "1", **env}.items():
            docker += ["-e", f"{k}={v}"]
        return docker + [self.IMAGES[step.toolchain], *cmd]

    def run(self, step, workspace, timeout):
        start = time.monotonic()
        env = {k: v for k, v in os.environ.items() if k.upper() in ENV_ALLOWLIST | {"DOCKER_HOST"}}
        code, out, timed_out = _run_process(self.command(step, workspace), workspace, env, timeout)
        status = "error" if timed_out else ("passed" if code == 0 else "failed")
        return StepResult(step.name, " ".join(step.command), status, code, round(time.monotonic() - start, 1), _tail(out))


def get_executor() -> Executor:
    mode = get_settings().factory_execution_mode
    return {"docker": DockerExecutor, "local": LocalExecutor}.get(mode, DisabledExecutor)()


def qa_steps(executor: Executor, files: dict[str, str]) -> list[Step]:
    """The fixed QA pipeline. Commands are chosen by the factory, never by an AI agent."""
    s = get_settings()
    steps: list[Step] = []
    if "backend/requirements.txt" in files:
        steps += [
            Step("Backend: create virtualenv", "python", "backend", ["{python}", "-m", "venv", ".venv"]),
            Step("Backend: install dependencies", "python", "backend",
                 ["{venv_python}", "-m", "pip", "install", "-q", "-r", "requirements.txt"], network=True),
            Step("Backend: API tests (pytest)", "python", "backend",
                 ["{venv_python}", "-m", "pytest", "-q", "--junitxml=../reports/backend-junit.xml"]),
        ]
    if "frontend/package.json" in files and s.factory_run_frontend_build:
        steps += [
            Step("Frontend: install dependencies", "node", "frontend", ["{npm}", "install", "--no-audit", "--no-fund"], network=True),
            Step("Frontend: type-check and build", "node", "frontend", ["{npm}", "run", "build"]),
        ]
        if s.factory_run_e2e_tests and any(p.startswith("frontend/e2e/") for p in files) and executor.name == "local":
            steps += [
                Step("Frontend: install Playwright browser", "node", "frontend", ["{npx}", "playwright", "install", "chromium"], network=True),
                Step("Frontend: end-to-end tests (Playwright)", "node", "frontend", ["{npx}", "playwright", "test"],
                     env={"BACKEND_CMD": "{e2e_backend}"}),
            ]
    return steps
