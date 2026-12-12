"""Import projects from the standalone AI Software Factory starter into NOVA AI (one-time, idempotent).

    python -m app.factory.import_starter --source "D:\\ai-software-factory-starter\\ai-software-factory-starter" --email you@example.com

* Reads the starter's backend/factory.db read-only and never modifies the starter folder.
* Artifacts keep their exact content and SHA-256. Legacy kinds (SRS_DRAFT, PROTOTYPE_SPEC) are kept as LEGACY_*.
* Approvals keep their decision, hash and date; the original decider is noted in the comment. They are attributed to
  the importing user. The starter had no requirements/architecture gates, so projects that were still in design
  re-enter NOVA at requirements review; finished projects keep their delivery and deployment state.
* Workspaces (with git history) and delivery ZIPs are copied into NOVA's factory workspace folder.
* Running it again skips projects that were already imported (ids are derived from the starter ids).
Not imported (duplicates of NOVA features): the starter's voice-assistant analytics, company profile and login sessions.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.ai.pricing import cost_usd
from app.factory import workspace
from app.factory.workflow import GATE_ARTIFACT, Gate, Stage
from app.models import (AuditLog, FactoryAgentRun, FactoryApproval, FactoryArtifact, FactoryProject, Membership,
                        Organization, User)

NS = uuid.UUID("6f1c2a52-0d3e-4b8e-9a51-7a0a3c1f0e11")
KNOWN_KINDS = {"PROJECT_PLAN", "SRS", "ARCHITECTURE", "DB_DESIGN", "UI_DESIGN", "PROTOTYPE", "SOURCE_MANIFEST",
               "CODE_REVIEW", "SECURITY_REVIEW", "TEST_PLAN", "TEST_REPORT", "BUG_FIX_PROPOSAL", "DELIVERY_REPORT"}


def _dt(v) -> datetime:
    if not v:
        return datetime.now(timezone.utc)
    d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _status(old: str, approvals: list[dict], has_srs: bool) -> str:
    deployed = any(a["stage"] == "DEPLOY" and a["decision"] == "APPROVE" for a in approvals)
    return {
        "RELEASE": Stage.DEPLOY_AUTHORIZED if deployed else Stage.RELEASE,
        "DELIVERY_REVIEW": Stage.DELIVERY_REVIEW,
        "DELIVERY_PREP": Stage.QA_DONE,
        "QA_READY": Stage.QA_READY, "QA_EXECUTION": Stage.QA_READY,
    }.get(old, Stage.REQUIREMENTS_REVIEW if has_srs else Stage.REQUIREMENTS)


def target_org(db: Session, email: str) -> tuple[User, Organization]:
    email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None:  # same id the development sign-in would give this email
        user = User(id=uuid.uuid5(uuid.NAMESPACE_URL, f"nova-dev:{email}"), email=email)
        db.add(user)
        db.flush()
    m = db.scalar(select(Membership).where(Membership.user_id == user.id, Membership.role.in_(("owner", "admin")))
                  .order_by(Membership.created_at).limit(1))
    if m is None:
        org = Organization(name=f"{email.split('@')[0][:60]}'s workspace", slug=f"imported-{uuid.uuid4().hex[:10]}")
        db.add(org)
        db.flush()
        db.add(Membership(org_id=org.id, user_id=user.id, role="owner"))
        db.flush()
        return user, org
    return user, db.get(Organization, m.org_id)


def import_starter(db: Session, source: Path, email: str) -> list[str]:
    dbfile = source / "backend" / "factory.db"
    if not dbfile.is_file():
        raise SystemExit(f"Starter database not found: {dbfile}")
    src = sqlite3.connect(f"file:{dbfile.as_posix()}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    user, org = target_org(db, email)
    report = []
    for p in src.execute("SELECT * FROM projects ORDER BY id"):
        pid = uuid.uuid5(NS, f"starter-project-{p['id']}")
        if db.get(FactoryProject, pid) is not None:
            report.append(f"skip  #{p['id']} {p['name']!r} (already imported)")
            continue
        arts = [dict(a) for a in src.execute("SELECT * FROM artifacts WHERE project_id=? ORDER BY id", (p["id"],))]
        apps = [dict(a) for a in src.execute("SELECT * FROM approvals WHERE project_id=? ORDER BY id", (p["id"],))]
        has_srs = any(a["kind"] == "SRS" for a in arts)
        project = FactoryProject(
            id=pid, org_id=org.id, created_by=user.id, name=p["name"].strip()[:200], description=p["description"] or "",
            platforms=json.loads(p["platforms"] or "[]"), frontend=p["frontend"], backend=p["backend"],
            database=p["database"], erp=p["erp"], design_preferences=json.loads(p["design_preferences"] or "{}"),
            status=_status(p["status"], apps, has_srs), created_at=_dt(p["created_at"]))
        db.add(project)
        db.flush()

        versions: dict[str, int] = {}
        by_sha: dict[str, list[FactoryArtifact]] = {}
        for a in arts:
            kind = a["kind"] if a["kind"] in KNOWN_KINDS else f"LEGACY_{a['kind']}"[:40]
            if kind.startswith("LEGACY_"):  # legacy rows reused version numbers: renumber in creation order
                versions[kind] = versions.get(kind, 0) + 1
                version = versions[kind]
            else:
                version = a["version"]
            art = FactoryArtifact(id=uuid.uuid5(NS, f"starter-artifact-{a['id']}"), project_id=pid, kind=kind,
                                  version=version, content=a["content"], sha256=a["sha256"], created_at=_dt(a["created_at"]))
            db.add(art)
            by_sha.setdefault(a["sha256"], []).append(art)

        for a in apps:
            gate = a["stage"] if a["stage"] in Gate.__members__ else f"LEGACY_{a['stage']}"[:40]
            want = GATE_ARTIFACT.get(gate)
            match = next((x for x in by_sha.get(a["artifact_sha256"], []) if x.kind == want), None) or \
                (by_sha.get(a["artifact_sha256"]) or [None])[0]
            db.add(FactoryApproval(
                id=uuid.uuid5(NS, f"starter-approval-{a['id']}"), project_id=pid, gate=gate, decision=a["decision"],
                artifact_kind=match.kind if match else "UNKNOWN", artifact_version=match.version if match else 0,
                artifact_sha256=a["artifact_sha256"] or "", decided_by=user.id, decided_role="owner",
                comment=f"[Imported from the factory starter; decided by {a['decided_by']!r}] {a['comment'] or ''}".strip(),
                created_at=_dt(a["created_at"])))

        for r in src.execute("SELECT * FROM agent_runs WHERE project_id=? ORDER BY id", (p["id"],)):
            db.add(FactoryAgentRun(
                id=uuid.uuid5(NS, f"starter-run-{r['id']}"), project_id=pid, agent=r["agent"], status=r["status"],
                provider=r["provider"], model=r["model"], summary=r["summary"] or "", error=r["error"] or "",
                input_tokens=r["input_tokens"] or 0, output_tokens=r["output_tokens"] or 0,
                cost_usd=cost_usd(r["model"] or "", r["input_tokens"] or 0, r["output_tokens"] or 0),
                started_at=_dt(r["started_at"]), finished_at=_dt(r["finished_at"]) if r["finished_at"] else None))

        for e in src.execute("SELECT * FROM audit_events WHERE project_id=? ORDER BY id", (p["id"],)):
            db.add(AuditLog(org_id=org.id, actor_user_id=None, action=f"factory.imported.{e['event']}".lower()[:80],
                            target_type="factory_project", target_id=str(pid),
                            details={"detail": e["detail"], "actor": e["actor"], "correlation_id": e["correlation_id"]},
                            created_at=_dt(e["created_at"])))

        # Workspace with git history, and delivery packages.
        old_ws = source / "workspaces" / f"project-{p['id']}"
        if old_ws.is_dir():
            dest = workspace.root() / f"project-{pid.hex}"
            if not dest.exists():
                shutil.copytree(old_ws, dest, symlinks=False,
                                ignore=shutil.ignore_patterns("node_modules", ".venv", "__pycache__", "dist", "*.db"))
        for z in (source / "workspaces" / "deliveries").glob(f"project-{p['id']}-delivery-v*.zip"):
            target = workspace.deliveries_dir() / z.name
            if not target.exists():
                shutil.copy2(z, target)

        db.add(AuditLog(org_id=org.id, actor_user_id=user.id, action="factory.project.imported",
                        target_type="factory_project", target_id=str(pid),
                        details={"starter_id": p["id"], "artifacts": len(arts), "approvals": len(apps),
                                 "starter_status": p["status"], "status": str(project.status)}))
        db.commit()
        report.append(f"import #{p['id']} {p['name']!r}: {len(arts)} artifacts, {len(apps)} approvals, "
                      f"status {p['status']} -> {project.status}")
    src.close()
    return report


def main() -> None:
    from app.db.session import get_engine
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, help="Folder of the starter repository")
    ap.add_argument("--email", required=True, help="NOVA user who will own the imported projects")
    args = ap.parse_args()
    db = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)()
    try:
        for line in import_starter(db, Path(args.source), args.email):
            print(line)
    finally:
        db.close()


if __name__ == "__main__":
    main()
