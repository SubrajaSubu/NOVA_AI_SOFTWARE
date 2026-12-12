"""Artifacts, gates, audit and rendering for the Software Factory."""
from __future__ import annotations

import hashlib
import json
import uuid

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.factory.agents.outputs import (
    ArchitectureOutput, DatabaseDesignOutput, PrototypeOutput, ProjectPlanOutput, ReviewOutput, SRSOutput,
    TestPlanOutput, UIDesignOutput,
)
from app.factory.schemas import DesignPreferences
from app.factory.workflow import ARCHITECTURE_BUNDLE, GATE_ARTIFACT, ArtifactKind, Gate
from app.models import AuditLog, FactoryApproval, FactoryArtifact, FactoryBug, FactoryProject

SCHEMAS: dict[str, type[BaseModel]] = {
    ArtifactKind.PROJECT_PLAN: ProjectPlanOutput,
    ArtifactKind.SRS: SRSOutput,
    ArtifactKind.ARCHITECTURE: ArchitectureOutput,
    ArtifactKind.DB_DESIGN: DatabaseDesignOutput,
    ArtifactKind.UI_DESIGN: UIDesignOutput,
    ArtifactKind.PROTOTYPE: PrototypeOutput,
    ArtifactKind.CODE_REVIEW: ReviewOutput,
    ArtifactKind.SECURITY_REVIEW: ReviewOutput,
    ArtifactKind.TEST_PLAN: TestPlanOutput,
}


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def design_preferences(p: FactoryProject) -> dict:
    try:
        return DesignPreferences.model_validate(p.design_preferences or {}).model_dump()
    except Exception:  # noqa: BLE001
        return DesignPreferences().model_dump()


def project_out(p: FactoryProject) -> dict:
    return {"id": str(p.id), "org_id": str(p.org_id), "name": p.name, "description": p.description,
            "platforms": list(p.platforms or []), "frontend": p.frontend, "backend": p.backend,
            "database": p.database, "erp": p.erp, "status": p.status, "design_preferences": design_preferences(p),
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "updated_at": p.updated_at.isoformat() if p.updated_at else None}


def audit(db: Session, project: FactoryProject | None, action: str, *, actor_id: uuid.UUID | None = None,
          details: dict | None = None, ip: str | None = None, commit: bool = True) -> None:
    """Factory events go to NOVA's shared audit_logs table, scoped to the project's organization."""
    db.add(AuditLog(org_id=project.org_id if project else None, actor_user_id=actor_id, action=f"factory.{action}"[:80],
                    target_type="factory_project" if project else None, target_id=str(project.id) if project else None,
                    ip=ip, details=details or {}))
    if commit:
        db.commit()


def latest(db: Session, project_id: uuid.UUID, kind: str) -> FactoryArtifact | None:
    return db.scalar(select(FactoryArtifact).where(FactoryArtifact.project_id == project_id, FactoryArtifact.kind == kind)
                     .order_by(FactoryArtifact.version.desc()).limit(1))


def load(artifact: FactoryArtifact | None):
    if artifact is None:
        return None
    schema = SCHEMAS.get(artifact.kind)
    data = json.loads(artifact.content)
    return schema.model_validate(data) if schema else data


def save_artifact(db: Session, project: FactoryProject, kind: str, data, correlation_id: str = "",
                  actor_id: uuid.UUID | None = None) -> FactoryArtifact:
    if isinstance(data, BaseModel):
        content = data.model_dump_json(indent=2)
    elif isinstance(data, (dict, list)):
        content = json.dumps(data, indent=2)
    else:
        content = str(data)
    prev = latest(db, project.id, kind)
    artifact = FactoryArtifact(project_id=project.id, kind=kind, version=1 if prev is None else prev.version + 1,
                               content=content, sha256=sha256(content))
    db.add(artifact)
    db.commit()
    audit(db, project, "artifact.created", actor_id=actor_id,
          details={"kind": kind, "version": artifact.version, "sha256": artifact.sha256, "correlation_id": correlation_id})
    return artifact


# ----------------------------------------------------------------------------- gates
def gate_subject(db: Session, project_id: uuid.UUID, gate: str) -> dict | None:
    """The exact thing a gate decision is bound to right now: kind, version, sha256. None if it does not exist yet."""
    kind = GATE_ARTIFACT[gate]
    if kind == "ARCHITECTURE_BUNDLE":
        parts = [latest(db, project_id, k) for k in ARCHITECTURE_BUNDLE]
        if any(p is None for p in parts):
            return None
        combined = "\n".join(f"{p.kind}:v{p.version}:{p.sha256}" for p in parts)
        return {"kind": kind, "version": parts[0].version, "sha256": sha256(combined),
                "parts": [{"kind": p.kind, "version": p.version, "sha256": p.sha256} for p in parts]}
    art = latest(db, project_id, kind)
    if art is None:
        return None
    return {"kind": kind, "version": art.version, "sha256": art.sha256, "artifact_id": str(art.id)}


def approvals(db: Session, project_id: uuid.UUID) -> list[FactoryApproval]:
    return list(db.scalars(select(FactoryApproval).where(FactoryApproval.project_id == project_id)
                           .order_by(FactoryApproval.created_at, FactoryApproval.id)))


def gate_approved(db: Session, project_id: uuid.UUID, gate: str, rows: list[FactoryApproval] | None = None) -> bool:
    """A gate is open only if the latest decision on it is APPROVE *and* it was made for the current artifact hash."""
    subject = gate_subject(db, project_id, gate)
    if subject is None:
        return False
    rows = rows if rows is not None else approvals(db, project_id)
    decisions = [a for a in rows if a.gate == gate]
    if not decisions:
        return False
    last = decisions[-1]
    return last.decision == "APPROVE" and last.artifact_sha256 == subject["sha256"]


def gate_status(db: Session, project_id: uuid.UUID) -> list[dict]:
    from app.factory.workflow import ACTION_GATES, GATE_LABELS, GATE_STAGES
    rows = approvals(db, project_id)
    out = []
    for gate in Gate:
        subject = gate_subject(db, project_id, gate)
        decisions = [a for a in rows if a.gate == gate]
        last = decisions[-1] if decisions else None
        out.append({
            "gate": str(gate), "label": GATE_LABELS[gate], "action_gate": gate in ACTION_GATES,
            "stages": sorted(GATE_STAGES[gate]), "subject": subject,
            "approved": gate_approved(db, project_id, gate, rows),
            "stale": bool(last and last.decision == "APPROVE" and subject and last.artifact_sha256 != subject["sha256"]),
            "last_decision": approval_out(last) if last else None,
        })
    return out


def approval_out(a: FactoryApproval) -> dict:
    return {"id": str(a.id), "gate": a.gate, "decision": a.decision, "artifact_kind": a.artifact_kind,
            "artifact_version": a.artifact_version, "artifact_sha256": a.artifact_sha256, "comment": a.comment,
            "decided_by": str(a.decided_by) if a.decided_by else None, "decided_role": a.decided_role,
            "created_at": a.created_at.isoformat() if a.created_at else None}


def record_approval(db: Session, project: FactoryProject, gate: str, decision: str, comment: str,
                    subject: dict, user_id: uuid.UUID, role: str, ip: str | None = None) -> FactoryApproval:
    a = FactoryApproval(project_id=project.id, gate=gate, decision=decision, artifact_kind=subject["kind"],
                        artifact_version=subject["version"], artifact_sha256=subject["sha256"], comment=comment,
                        decided_by=user_id, decided_role=role)
    db.add(a)
    db.commit()
    audit(db, project, "approval", actor_id=user_id, ip=ip,
          details={"gate": gate, "decision": decision, "artifact_kind": subject["kind"],
                   "artifact_version": subject["version"], "sha256": subject["sha256"], "comment": comment[:500]})
    return a


# ----------------------------------------------------------------------------- bugs
def add_bug(db: Session, project: FactoryProject, source: str, severity: str, title: str, detail: str = "",
            file: str = "") -> None:
    exists = db.scalar(select(FactoryBug).where(FactoryBug.project_id == project.id, FactoryBug.source == source,
                                                FactoryBug.title == title[:300], FactoryBug.file == file[:400],
                                                FactoryBug.status == "OPEN"))
    if exists is None:
        db.add(FactoryBug(project_id=project.id, source=source, severity=severity, title=title[:300],
                          detail=detail[:8000], file=file[:400]))


def bug_out(b: FactoryBug) -> dict:
    return {"id": str(b.id), "source": b.source, "severity": b.severity, "title": b.title, "detail": b.detail,
            "file": b.file, "status": b.status, "created_at": b.created_at.isoformat() if b.created_at else None,
            "updated_at": b.updated_at.isoformat() if b.updated_at else None}


# ----------------------------------------------------------------------------- markdown rendering
def _bullets(items) -> str:
    return "\n".join(f"- {i}" for i in items) or "- (none)"


def _render_base(kind: str, content: str) -> str:
    try:
        d = json.loads(content)
    except json.JSONDecodeError:
        return content
    if kind == ArtifactKind.SRS:
        out = ["# Software Requirements Specification", d["summary"], "## Actors",
               _bullets(f"**{a['name']}** – {a['description']}" for a in d["actors"]),
               "## Modules", _bullets(f"**{m['name']}** – {m['description']}" for m in d["modules"])]
        for title, key in (("Functional requirements", "functional_requirements"),
                           ("Non-functional requirements", "non_functional_requirements")):
            out.append(f"## {title}")
            for r in d[key]:
                out.append(f"### {r['id']} {r['title']} ({r['priority']})\n{r['description']}\n\nAcceptance criteria:\n"
                           + _bullets(r["acceptance_criteria"]))
        out += ["## User stories", _bullets(f"**{s['id']}** As a {s['role']}, I want to {s['goal']} so that {s['benefit']}. "
                                            f"({', '.join(s['requirement_ids'])})" for s in d["user_stories"]),
                "## Assumptions", _bullets(d["assumptions"]), "## Open questions", _bullets(d["open_questions"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.ARCHITECTURE:
        out = ["# Architecture", d["overview"], "## Technology stack",
               "| Layer | Technology | Rationale |\n|---|---|---|\n"
               + "\n".join(f"| {s['layer']} | {s['technology']} | {s['rationale']} |" for s in d["stack"]),
               "## Components", _bullets(f"**{c['name']}** – {c['responsibility']}" for c in d["components"]),
               "## Data model"]
        for e in d["entities"]:
            out.append(f"### {e['name']} (`{e['table']}`)\n{e['description']}\n\n| Field | Type | Required | Description |\n|---|---|---|---|\n"
                       + "\n".join(f"| {f['name']} | {f['type']} | {'yes' if f['required'] else ''} | {f['description']} |" for f in e["fields"]))
        out += ["## API contract", "| Method | Path | Summary |\n|---|---|---|\n"
                + "\n".join(f"| {x['method']} | `{x['path']}` | {x['summary']} |" for x in d["endpoints"]),
                "## Integrations", _bullets(f"**{i['name']}** – {i['approach']}{' (mocked)' if i['mocked'] else ''}" for i in d["integrations"]),
                "## Non-functional design", _bullets(d["non_functional"]), "## Risks", _bullets(d["risks"]),
                "## Trade-offs", _bullets(d["trade_offs"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.UI_DESIGN:
        t = d["design_tokens"]
        out = ["# UI/UX design"]
        if d.get("visual_style"):
            out += ["## Visual direction", d["visual_style"]]
        out += ["## Design tokens", _bullets(f"**{k}**: `{v}`" for k, v in t.items())]
        if d.get("motion"):
            m = d["motion"]
            out += ["## Motion", f"Level **{m['level']}** · {m['duration_ms']} ms · `{m['easing']}`", _bullets(m["principles"])]
        if d.get("animations"):
            out += ["| Animation | Element | Trigger | Description |\n|---|---|---|---|\n"
                    + "\n".join(f"| {a['name']} | {a['element']} | {a['trigger']} | {a['description']} |" for a in d["animations"])]
        if d.get("imagery"):
            out += ["## Imagery", _bullets(d["imagery"])]
        out += ["## Screens"]
        out += [f"### {s['name']} (`{s['id']}`)\n{s['purpose']}\n\n{s['platform_notes']}\n\n" + _bullets(s["key_elements"]) for s in d["screens"]]
        out += ["## User flows"] + [f"### {f['name']}\n" + "\n".join(f"{i + 1}. {x}" for i, x in enumerate(f["steps"])) for f in d["user_flows"]]
        out += ["## Accessibility", _bullets(d["accessibility"]), "## Responsive rules", _bullets(d["responsive_rules"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.PROTOTYPE:
        return "# Prototype\n\n" + _bullets(f"**{s['title']}** (`{s['id']}`) – {s['description']}" for s in d["screens"])
    if kind == ArtifactKind.CODE_REVIEW:
        out = ["# Code review", d["summary"], f"Approved for QA: **{'yes' if d['approved_for_qa'] else 'no'}**", "## Findings"]
        out += [f"### [{f['severity'].upper()}] {f['title']}\n`{f['file']}`\n\n{f['detail']}\n\n*Recommendation:* {f['recommendation']}" for f in d["findings"]] or ["No findings."]
        if d.get("files"):
            out.append("## Files fixed by the reviewer\n" + _bullets(f"`{f['path']}`" for f in d["files"]))
        return "\n\n".join(out)
    if kind == ArtifactKind.TEST_PLAN:
        out = ["# Test plan", d["summary"], "## Strategy", _bullets(d["strategy"]), "## Test cases",
               "| ID | Type | Title | Requirements | Expected |\n|---|---|---|---|---|\n"
               + "\n".join(f"| {c['id']} | {c['type']} | {c['title']} | {', '.join(c['requirement_ids'])} | {c['expected']} |" for c in d["test_cases"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.TEST_REPORT:
        out = [f"# Test report – {d['outcome']}", d["summary"]]
        for it in d["iterations"]:
            out.append(f"## Iteration {it['iteration']}")
            out.append("| Step | Status | Exit | Duration |\n|---|---|---|---|\n" + "\n".join(
                f"| {s['name']} | {s['status']} | {s['exit_code'] if s['exit_code'] is not None else ''} | {s['duration_s']}s |" for s in it["steps"]))
            if it.get("junit"):
                out.append(_bullets(f"{j['suite']}: {j['tests']} tests, {j['failures']} failed, {j['errors']} errors, {j['skipped']} skipped" for j in it["junit"]))
            if it.get("fix"):
                out.append(f"**Bug fixer:** {it['fix']}")
        return "\n\n".join(out)
    if kind == ArtifactKind.DELIVERY_REPORT:
        return "\n\n".join([f"# Delivery v{d['version']}", d["summary"], f"Test outcome: **{d['test_outcome']}**",
                            f"Source commit: `{d['commit'] or 'n/a'}`", "## Release notes", _bullets(d["release_notes"]),
                            "## Deployment steps", "\n".join(f"{i + 1}. {s}" for i, s in enumerate(d["deployment_steps"])),
                            "## Known issues", _bullets(d["known_issues"])])
    if kind == ArtifactKind.SOURCE_MANIFEST:
        return f"# Source manifest\n\nCommit `{d.get('commit') or 'n/a'}`\n\n" + _bullets(f"`{f['path']}` ({f['size']} bytes)" for f in d["files"])
    return "```json\n" + content + "\n```"


def render_markdown(kind: str, content: str) -> str:
    try:
        d = json.loads(content)
    except json.JSONDecodeError:
        return content
    if kind == ArtifactKind.PROJECT_PLAN:
        out = ["# Project plan & business requirements (BRD)", d["summary"],
               "## Business objectives", _bullets(d["business_objectives"]),
               "## In scope", _bullets(d["scope_in"]), "## Out of scope", _bullets(d["scope_out"]),
               "## Stakeholders", _bullets(d["stakeholders"]), "## Success metrics", _bullets(d["success_metrics"]),
               "## Milestones"]
        out += [f"### {m['name']}\nAgents: {', '.join(m['agents'])}" + (f" · Gate: **{m['gate']}**" if m["gate"] else "")
                + "\n\n" + _bullets(m["deliverables"]) for m in d["milestones"]]
        out += ["## Risks", _bullets(d["risks"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.DB_DESIGN:
        out = ["# Database design", d["summary"], f"Engine: **{d['engine']}**"]
        for t in d["tables"]:
            out.append(f"### `{t['name']}`\n{t['purpose']}\n\n| Column | Type | Constraints |\n|---|---|---|\n"
                       + "\n".join(f"| {c['name']} | {c['type']} | {c['constraints']} |" for c in t["columns"])
                       + ("\n\nIndexes:\n" + _bullets(f"`{i}`" for i in t["indexes"]) if t["indexes"] else ""))
        out += ["## Relationships", _bullets(d["relationships"]), "## Data retention", _bullets(d["data_retention"]),
                "## Migration strategy", _bullets(d["migration_strategy"])]
        return "\n\n".join(out)
    if kind == ArtifactKind.SECURITY_REVIEW:
        return _render_base(ArtifactKind.CODE_REVIEW, content).replace("# Code review", "# Security review", 1)
    if kind == ArtifactKind.BUG_FIX_PROPOSAL:
        return "\n\n".join(["# Bug fix proposal (not applied until approved)", d.get("analysis", ""),
                            "## Files the Debugging Agent wants to change",
                            _bullets(f"`{f['path']}` ({len(f['content'])} chars)" for f in d.get("files", []))])
    return _render_base(kind, content)
