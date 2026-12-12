"""Software Factory HTTP API: /v1/factory/*

Every route is tenant-scoped: a project is visible only to members of its organization (404 otherwise, so ids
cannot be probed). Gate decisions require the owner or admin role and the exact artifact hash that was reviewed.
"""
from __future__ import annotations

import json
import re
import secrets
import time
import uuid
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.providers import describe_provider
from app.core.config import Settings, get_settings
from app.core.security import AuthError, AuthUser, verify_token
from app.db.session import get_db
from app.factory import services, workspace
from app.factory.agents.outputs import SRSOutput
from app.factory.executor import get_executor
from app.factory.schemas import (AssistantRequest, BugUpdate, DecisionRequest, DevLoginRequest, FeedbackRequest, ProjectCreate,
                                 ProjectUpdate)
from app.factory.worker import active_job, enqueue
from app.factory.workflow import (ACTION_GATES, AGENTS, APPROVER_ROLES, EDITABLE_STAGES, EDITOR_ROLES, GATE_LABELS,
                                  GATE_STAGES, PHASES, PLATFORMS, STYLES, ArtifactKind, Gate, JobKind, Stage)
from app.models import (FactoryAgentRun, FactoryArtifact, FactoryBug, FactoryJob, FactoryProject, Membership,
                        Organization, User)
from app.models.tenancy import AuditLog

router = APIRouter(prefix="/v1/factory", tags=["software-factory"])
bearer = HTTPBearer(auto_error=False)
DB = Annotated[Session, Depends(get_db)]

DEV_ISSUER = "nova-dev-login"
DEV_AUDIENCE = "nova-factory-dev"


# ============================================================================ auth
@lru_cache
def _dev_secret(configured: str) -> str:
    return configured or secrets.token_urlsafe(48)  # random per process unless DEV_LOGIN_SECRET is set


def _verify_dev_token(token: str, settings: Settings) -> AuthUser:
    try:
        claims = jwt.decode(token, _dev_secret(settings.dev_login_secret), algorithms=["HS256"], audience=DEV_AUDIENCE,
                            issuer=DEV_ISSUER, options={"require": ["exp", "sub"]})
        return AuthUser(id=uuid.UUID(claims["sub"]), email=claims.get("email"))
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise AuthError("Invalid or expired token") from exc


def factory_user(creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
                 settings: Annotated[Settings, Depends(get_settings)], db: DB) -> User:
    """Supabase token (same as the rest of NOVA), or in development only a local dev-login token."""
    unauth = HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    if creds is None or creds.scheme.lower() != "bearer":
        raise unauth
    try:
        auth = verify_token(creds.credentials, settings)
    except AuthError:
        if not settings.dev_login_allowed:
            raise unauth
        try:
            auth = _verify_dev_token(creds.credentials, settings)
        except AuthError:
            raise unauth
    user = db.get(User, auth.id)
    if user is None:
        user = User(id=auth.id, email=auth.email)
        db.add(user)
        db.commit()
    return user


FactoryUser = Annotated[User, Depends(factory_user)]


@router.post("/dev-login")
def dev_login(body: DevLoginRequest, request: Request, db: DB, settings: Annotated[Settings, Depends(get_settings)]):
    """Development only: a local sign-in for the factory when Supabase is not configured. 404 in production."""
    if not settings.dev_login_allowed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    email = body.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(id=uuid.uuid5(uuid.NAMESPACE_URL, f"nova-dev:{email}"), email=email,
                    display_name=body.name.strip() or None)
        db.add(user)
        db.commit()
    now = int(time.time())
    token = jwt.encode({"sub": str(user.id), "email": email, "iss": DEV_ISSUER, "aud": DEV_AUDIENCE, "iat": now,
                        "exp": now + 12 * 3600}, _dev_secret(settings.dev_login_secret), algorithm="HS256")
    services.audit(db, None, "dev_login", actor_id=user.id, ip=request.client.host if request.client else None)
    return {"access_token": token, "token_type": "bearer", "expires_in": 12 * 3600,
            "user": {"id": str(user.id), "email": email}}


# ============================================================================ tenancy helpers
def _slug(name: str) -> str:
    return f"{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')[:60] or 'org'}-{secrets.token_hex(3)}"


def ensure_personal_org(db: Session, user: User) -> None:
    """First factory visit for a user with no organization: create a personal one (they are its owner)."""
    if db.scalar(select(Membership.id).where(Membership.user_id == user.id).limit(1)) is not None:
        return
    name = f"{(user.display_name or (user.email or 'My').split('@')[0])[:60]}'s workspace"
    org = Organization(name=name, slug=_slug(name))
    db.add(org)
    db.flush()
    db.add(Membership(org_id=org.id, user_id=user.id, role="owner"))
    services.audit(db, None, "org.personal_created", actor_id=user.id, details={"org_id": str(org.id)}, commit=False)
    db.commit()


def _role(db: Session, org_id: uuid.UUID, user: User) -> str | None:
    return db.scalar(select(Membership.role).where(Membership.org_id == org_id, Membership.user_id == user.id))


def _project(db: Session, project_id: uuid.UUID, user: User, roles: tuple[str, ...] | None = None) -> tuple[FactoryProject, str]:
    p = db.get(FactoryProject, project_id)
    role = _role(db, p.org_id, user) if p else None
    if p is None or role is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if roles and role not in roles:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"Your role ({role}) cannot do this; needs {' or '.join(roles)}.")
    return p, role


def _idle(db: Session, p: FactoryProject) -> None:
    if active_job(db, p.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "An agent job is already running for this project.")


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _job_out(j: FactoryJob | None) -> dict | None:
    if j is None:
        return None
    return {"id": str(j.id), "kind": j.kind, "status": j.status, "progress": j.progress, "error": j.error,
            "created_at": j.created_at.isoformat() if j.created_at else None,
            "started_at": j.started_at.isoformat() if j.started_at else None,
            "finished_at": j.finished_at.isoformat() if j.finished_at else None}


def _artifact_meta(a: FactoryArtifact) -> dict:
    return {"id": str(a.id), "kind": a.kind, "version": a.version, "sha256": a.sha256,
            "created_at": a.created_at.isoformat() if a.created_at else None}


def _start(db: Session, p: FactoryProject, kind: str, user: User, payload: dict | None = None) -> dict:
    _idle(db, p)
    return _job_out(enqueue(db, p, kind, payload, user.id))


# ============================================================================ context & system
@router.get("/context")
def context(user: FactoryUser, db: DB, settings: Annotated[Settings, Depends(get_settings)]):
    ensure_personal_org(db, user)
    rows = db.execute(select(Organization, Membership.role).join(Membership, Membership.org_id == Organization.id)
                      .where(Membership.user_id == user.id).order_by(Organization.created_at)).all()
    ok, detail = get_executor().available()
    return {
        "user": {"id": str(user.id), "email": user.email},
        "orgs": [{"id": str(o.id), "name": o.name, "role": r} for o, r in rows],
        "system": {**describe_provider(settings), "effort": settings.factory_effort,
                   "execution_mode": settings.factory_execution_mode, "execution_available": ok, "execution_detail": detail,
                   "worker_mode": settings.resolved_worker_mode, "dev_login": settings.dev_login_allowed},
        "gates": [{"gate": str(g), "label": GATE_LABELS[g], "action_gate": g in ACTION_GATES} for g in Gate],
        "agents": [{"name": n, "role": d} for n, d in AGENTS],
        "phases": [{"name": n, "stages": [str(s) for s in st]} for n, st in PHASES],
        "platforms": PLATFORMS, "styles": STYLES, "approver_roles": list(APPROVER_ROLES),
    }


# ============================================================================ projects
@router.get("/projects")
def list_projects(user: FactoryUser, db: DB, org_id: uuid.UUID | None = None):
    q = (select(FactoryProject, Membership.role).join(Membership, Membership.org_id == FactoryProject.org_id)
         .where(Membership.user_id == user.id))
    if org_id:
        q = q.where(FactoryProject.org_id == org_id)
    out = []
    for p, role in db.execute(q.order_by(FactoryProject.created_at.desc())).all():
        job = db.scalar(select(FactoryJob).where(FactoryJob.project_id == p.id).order_by(FactoryJob.created_at.desc()).limit(1))
        out.append({**services.project_out(p), "role": role, "job": _job_out(job),
                    "pending_gates": _pending_gates(db, p)})
    return out


def _pending_gates(db: Session, p: FactoryProject) -> list[str]:
    return [str(g) for g, stages in GATE_STAGES.items()
            if p.status in stages and not services.gate_approved(db, p.id, g)
            and services.gate_subject(db, p.id, g) is not None]


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, request: Request, user: FactoryUser, db: DB):
    ensure_personal_org(db, user)
    if body.org_id:
        try:
            org_id = uuid.UUID(body.org_id)
        except ValueError:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Organization not found")
    else:
        org_id = db.scalar(select(Membership.org_id).where(Membership.user_id == user.id,
                                                           Membership.role.in_(EDITOR_ROLES)).limit(1))
    role = _role(db, org_id, user) if org_id else None
    if role is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Organization not found")
    if role not in EDITOR_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Viewers cannot create projects.")
    p = FactoryProject(org_id=org_id, created_by=user.id, name=body.name.strip(), description=body.description.strip(),
                       platforms=list(body.platforms), frontend=body.frontend, backend=body.backend,
                       database=body.database, erp=body.erp, design_preferences=body.design_preferences.model_dump(),
                       status=Stage.REQUIREMENTS)
    db.add(p)
    db.commit()
    services.audit(db, p, "project.created", actor_id=user.id, ip=_ip(request), details={"name": p.name})
    job = enqueue(db, p, JobKind.ANALYSIS, {}, user.id) if body.start else None
    db.refresh(p)
    return {**services.project_out(p), "role": role, "job": _job_out(job)}


def _actions(db: Session, p: FactoryProject, role: str) -> list[str]:
    if active_job(db, p.id):
        return []
    s, acts = p.status, []
    editor, approver = role in EDITOR_ROLES, role in APPROVER_ROLES
    if editor and s in EDITABLE_STAGES:
        acts.append("edit_requirements")
    if editor and s == Stage.REQUIREMENTS:
        acts.append("run_analysis")
    if approver:
        acts += [f"decide:{g}" for g in _pending_gates(db, p)]
    if editor and s == Stage.DEVELOPMENT_APPROVAL and services.gate_approved(db, p.id, Gate.GENERATE_PRODUCTION_CODE):
        acts.append("start_development")
    if editor and s in (Stage.QA_READY, Stage.QA_DONE) and services.gate_approved(db, p.id, Gate.INSTALL_DEPENDENCIES) \
            and services.gate_approved(db, p.id, Gate.RUN_TESTS):
        acts.append("run_tests")
    if editor and s in (Stage.QA_DONE, Stage.DELIVERY_REVIEW):
        acts.append("prepare_delivery")
    return acts


@router.get("/projects/{project_id}")
def project_detail(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, role = _project(db, project_id, user)
    latest: dict[str, dict] = {}
    for a in db.scalars(select(FactoryArtifact).where(FactoryArtifact.project_id == p.id).order_by(FactoryArtifact.version)):
        latest[a.kind] = _artifact_meta(a)
    job = db.scalar(select(FactoryJob).where(FactoryJob.project_id == p.id).order_by(FactoryJob.created_at.desc()).limit(1))
    open_bugs = db.scalar(select(func.count()).select_from(FactoryBug)
                          .where(FactoryBug.project_id == p.id, FactoryBug.status == "OPEN"))
    return {**services.project_out(p), "role": role, "can_approve": role in APPROVER_ROLES,
            "can_edit": role in EDITOR_ROLES, "job": _job_out(job), "artifacts": latest,
            "gates": services.gate_status(db, p.id), "pending_gates": _pending_gates(db, p),
            "actions": _actions(db, p, role), "open_bugs": open_bugs or 0,
            "approvals": [services.approval_out(a) for a in reversed(services.approvals(db, p.id))]}


def _require_editable(db: Session, p: FactoryProject) -> None:
    _idle(db, p)
    if p.status not in EDITABLE_STAGES:
        raise HTTPException(status.HTTP_409_CONFLICT, "Requirements are locked once production coding has started.")


@router.patch("/projects/{project_id}")
def update_project(project_id: uuid.UUID, body: ProjectUpdate, request: Request, user: FactoryUser, db: DB):
    p, role = _project(db, project_id, user, EDITOR_ROLES)
    _require_editable(db, p)
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    for key, value in changes.items():
        setattr(p, key, value)
    if set(changes) - {"name"} and p.status != Stage.REQUIREMENTS:
        # The brief changed: the analysis must be redone and every downstream gate re-approved.
        p.status = Stage.REQUIREMENTS
    db.commit()
    services.audit(db, p, "project.updated", actor_id=user.id, ip=_ip(request), details={"fields": sorted(changes)})
    return services.project_out(p)


@router.put("/projects/{project_id}/srs")
def save_requirements(project_id: uuid.UUID, body: SRSOutput, request: Request, user: FactoryUser, db: DB):
    """Save the user's own SRS edits as a new version. The new hash needs a new REQUIREMENTS approval."""
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    _require_editable(db, p)
    if not body.modules or not body.functional_requirements:
        raise HTTPException(422, "Keep at least one module and one functional requirement.")
    ids = [r.id for r in body.functional_requirements + body.non_functional_requirements]
    if len(ids) != len(set(ids)):
        raise HTTPException(422, "Requirement ids must be unique.")
    art = services.save_artifact(db, p, ArtifactKind.SRS, body, actor_id=user.id)
    p.status = Stage.REQUIREMENTS_REVIEW
    db.commit()
    services.audit(db, p, "requirements.edited", actor_id=user.id, ip=_ip(request), details={"version": art.version})
    return _artifact_meta(art)


@router.post("/projects/{project_id}/analysis")
def run_analysis(project_id: uuid.UUID, body: FeedbackRequest, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    _require_editable(db, p)
    return _start(db, p, JobKind.ANALYSIS, user, {"feedback": body.feedback.strip()})


# ============================================================================ gates (owner/admin only)
@router.post("/projects/{project_id}/decisions")
def decide(project_id: uuid.UUID, body: DecisionRequest, request: Request, user: FactoryUser, db: DB):
    p, role = _project(db, project_id, user)
    if role not in APPROVER_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only organization owners and admins can decide approval gates.")
    _idle(db, p)
    gate = Gate(body.gate)
    if p.status not in GATE_STAGES[gate]:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{GATE_LABELS[gate]} is not open (project stage: {p.status}).")
    subject = services.gate_subject(db, p.id, gate)
    if subject is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "There is nothing to approve yet.")
    if body.artifact_sha256 != subject["sha256"]:
        raise HTTPException(status.HTTP_409_CONFLICT, "The artifact changed since you reviewed it. Reload and review the current version.")
    if gate in ACTION_GATES and body.decision != "APPROVE":
        raise HTTPException(422, "This gate authorizes an action: only APPROVE is accepted.")
    if body.decision != "APPROVE" and not body.comment.strip():
        raise HTTPException(422, "Describe the changes you want (or why you reject it).")
    # Production coding needs the whole design chain to still be approved for the current versions.
    if gate == Gate.GENERATE_PRODUCTION_CODE:
        stale = [g for g in (Gate.REQUIREMENTS, Gate.ARCHITECTURE, Gate.PROTOTYPE) if not services.gate_approved(db, p.id, g)]
        if stale:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Approvals out of date: {', '.join(stale)}.")
    services.record_approval(db, p, gate, body.decision, body.comment.strip(), subject, user.id, role, _ip(request))

    job, fb = None, body.comment.strip()
    if body.decision == "APPROVE":
        if gate == Gate.REQUIREMENTS:
            job = enqueue(db, p, JobKind.ARCHITECTURE, {}, user.id)
        elif gate == Gate.ARCHITECTURE:
            job = enqueue(db, p, JobKind.PROTOTYPE, {}, user.id)
        elif gate == Gate.PROTOTYPE:
            p.status = Stage.DEVELOPMENT_APPROVAL
        elif gate == Gate.GENERATE_PRODUCTION_CODE:
            job = enqueue(db, p, JobKind.DEVELOPMENT, {}, user.id)
        elif gate == Gate.BUG_FIX:
            job = enqueue(db, p, JobKind.APPLY_FIX, {}, user.id)
        elif gate == Gate.DELIVERY:
            p.status = Stage.RELEASE
        elif gate == Gate.DEPLOY:
            p.status = Stage.DEPLOY_AUTHORIZED
    elif body.decision == "REQUEST_CHANGES":
        kind = {Gate.REQUIREMENTS: JobKind.ANALYSIS, Gate.ARCHITECTURE: JobKind.ARCHITECTURE,
                Gate.PROTOTYPE: JobKind.PROTOTYPE_REVISION, Gate.DELIVERY: JobKind.DELIVERY}.get(gate)
        if gate == Gate.BUG_FIX:
            p.status = Stage.QA_DONE
        elif kind:
            if gate == Gate.DELIVERY:
                p.status = Stage.QA_DONE
                db.commit()
            job = enqueue(db, p, kind, {"feedback": fb}, user.id)
    else:  # REJECT
        p.status = {Gate.REQUIREMENTS: Stage.REQUIREMENTS, Gate.ARCHITECTURE: Stage.REQUIREMENTS_REVIEW,
                    Gate.PROTOTYPE: Stage.ARCHITECTURE_REVIEW, Gate.BUG_FIX: Stage.QA_DONE,
                    Gate.DELIVERY: Stage.QA_DONE}.get(gate, p.status)
    db.commit()
    db.refresh(p)
    return {"gate": str(gate), "decision": body.decision, "artifact": subject, "project_status": p.status,
            "job": _job_out(job),
            "message": ("Deployment authorization recorded. NOVA never deploys by itself: run DEPLOYMENT.md from the "
                        "delivery package in your target environment.") if gate == Gate.DEPLOY else ""}


@router.post("/projects/{project_id}/development")
def start_development(project_id: uuid.UUID, user: FactoryUser, db: DB):
    """Retry development after a failure. Needs the production-code authorization for the current prototype."""
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    if p.status != Stage.DEVELOPMENT_APPROVAL:
        raise HTTPException(status.HTTP_409_CONFLICT, "The project is not waiting for development.")
    for g in (Gate.REQUIREMENTS, Gate.ARCHITECTURE, Gate.PROTOTYPE, Gate.GENERATE_PRODUCTION_CODE):
        if not services.gate_approved(db, p.id, g):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Production coding is not authorized ({g} missing or out of date).")
    return _start(db, p, JobKind.DEVELOPMENT, user)


@router.post("/projects/{project_id}/run-tests")
def run_tests(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    if p.status not in (Stage.QA_READY, Stage.QA_DONE):
        raise HTTPException(status.HTTP_409_CONFLICT, "There is no generated source to test yet.")
    for g in (Gate.INSTALL_DEPENDENCIES, Gate.RUN_TESTS):
        if not services.gate_approved(db, p.id, g):
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                f"{GATE_LABELS[g]} is missing or was given for a different source version.")
    return _start(db, p, JobKind.QA_EXECUTION, user)


@router.post("/projects/{project_id}/delivery")
def prepare_delivery(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    if p.status not in (Stage.QA_DONE, Stage.DELIVERY_REVIEW):
        raise HTTPException(status.HTTP_409_CONFLICT, "Finish QA before preparing the delivery.")
    return _start(db, p, JobKind.DELIVERY, user)


@router.get("/projects/{project_id}/delivery/download")
def download_delivery(project_id: uuid.UUID, request: Request, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    delivery = services.latest(db, p.id, ArtifactKind.DELIVERY_REPORT)
    if not delivery:
        raise HTTPException(404, "No delivery package yet.")
    name = json.loads(delivery.content).get("package", "")
    path = (workspace.deliveries_dir() / name).resolve()
    if not name or not path.is_file() or not path.is_relative_to(workspace.deliveries_dir()):
        raise HTTPException(404, "Delivery package file is missing.")
    services.audit(db, p, "delivery.downloaded", actor_id=user.id, ip=_ip(request), details={"version": delivery.version})
    return FileResponse(path, filename=f"{re.sub(r'[^A-Za-z0-9_-]+', '-', p.name)[:60]}-v{delivery.version}.zip",
                        media_type="application/zip")


# ============================================================================ read models
@router.get("/projects/{project_id}/artifacts")
def list_artifacts(project_id: uuid.UUID, user: FactoryUser, db: DB, kind: str | None = None):
    p, _ = _project(db, project_id, user)
    q = select(FactoryArtifact).where(FactoryArtifact.project_id == p.id)
    if kind:
        q = q.where(FactoryArtifact.kind == kind)
    return [_artifact_meta(a) for a in db.scalars(q.order_by(FactoryArtifact.created_at.desc()))]


@router.get("/projects/{project_id}/artifacts/{artifact_id}")
def get_artifact(project_id: uuid.UUID, artifact_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    a = db.get(FactoryArtifact, artifact_id)
    if a is None or a.project_id != p.id:
        raise HTTPException(404, "Artifact not found")
    try:
        data = json.loads(a.content)
    except json.JSONDecodeError:
        data = None
    return {**_artifact_meta(a), "data": data, "markdown": services.render_markdown(a.kind, a.content)}


@router.get("/projects/{project_id}/jobs")
def list_jobs(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    return [_job_out(j) for j in db.scalars(select(FactoryJob).where(FactoryJob.project_id == p.id)
                                            .order_by(FactoryJob.created_at.desc()).limit(50))]


def _run_out(r: FactoryAgentRun) -> dict:
    return {"id": str(r.id), "job_id": str(r.job_id) if r.job_id else None, "agent": r.agent, "status": r.status,
            "provider": r.provider, "model": r.model, "summary": r.summary, "error": r.error,
            "input_tokens": r.input_tokens, "output_tokens": r.output_tokens, "cache_read_tokens": r.cache_read_tokens,
            "cache_write_tokens": r.cache_write_tokens, "cost_usd": r.cost_usd,
            "started_at": r.started_at.isoformat() if r.started_at else None,
            "finished_at": r.finished_at.isoformat() if r.finished_at else None}


@router.get("/projects/{project_id}/agent-runs")
def list_agent_runs(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    return [_run_out(r) for r in db.scalars(select(FactoryAgentRun).where(FactoryAgentRun.project_id == p.id)
                                            .order_by(FactoryAgentRun.started_at.desc()).limit(300))]


@router.get("/projects/{project_id}/audit")
def list_audit(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    rows = db.scalars(select(AuditLog).where(AuditLog.target_type == "factory_project", AuditLog.target_id == str(p.id))
                      .order_by(AuditLog.created_at.desc()).limit(500))
    emails = {}
    out = []
    for e in rows:
        if e.actor_user_id and e.actor_user_id not in emails:
            u = db.get(User, e.actor_user_id)
            emails[e.actor_user_id] = u.email if u else None
        out.append({"id": str(e.id), "action": e.action, "details": e.details,
                    "actor": emails.get(e.actor_user_id) if e.actor_user_id else "system",
                    "created_at": e.created_at.isoformat() if e.created_at else None})
    return out


@router.get("/projects/{project_id}/files")
def list_files(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    return {**workspace.manifest(p.id), "history": workspace.git_log(p.id)}


@router.get("/projects/{project_id}/files/content")
def file_content(project_id: uuid.UUID, user: FactoryUser, db: DB, path: str = Query(min_length=1, max_length=400)):
    p, _ = _project(db, project_id, user)
    try:
        return {"path": path, "content": workspace.read_file(p.id, path)}
    except (workspace.WorkspaceError, FileNotFoundError):
        raise HTTPException(404, "File not found")


@router.get("/projects/{project_id}/bugs")
def list_bugs(project_id: uuid.UUID, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user)
    return [services.bug_out(b) for b in db.scalars(select(FactoryBug).where(FactoryBug.project_id == p.id)
                                                    .order_by(FactoryBug.created_at.desc()))]


@router.patch("/projects/{project_id}/bugs/{bug_id}")
def update_bug(project_id: uuid.UUID, bug_id: uuid.UUID, body: BugUpdate, request: Request, user: FactoryUser, db: DB):
    p, _ = _project(db, project_id, user, EDITOR_ROLES)
    b = db.get(FactoryBug, bug_id)
    if b is None or b.project_id != p.id:
        raise HTTPException(404, "Bug not found")
    b.status = body.status
    db.commit()
    services.audit(db, p, "bug.updated", actor_id=user.id, ip=_ip(request), details={"bug": b.title[:120], "status": b.status})
    return services.bug_out(b)


@router.get("/usage")
def usage(user: FactoryUser, db: DB, org_id: uuid.UUID | None = None):
    """AI usage and cost across the projects the caller can see."""
    q = (select(FactoryAgentRun, FactoryProject.name).join(FactoryProject, FactoryProject.id == FactoryAgentRun.project_id)
         .join(Membership, Membership.org_id == FactoryProject.org_id).where(Membership.user_id == user.id))
    if org_id:
        q = q.where(FactoryProject.org_id == org_id)
    totals = {"runs": 0, "input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "cost_usd": 0.0, "unpriced_runs": 0}
    by_agent: dict[str, dict] = {}
    by_model: dict[str, dict] = {}
    by_project: dict[str, dict] = {}
    for r, pname in db.execute(q).all():
        for bucket, key in ((by_agent, r.agent), (by_model, f"{r.provider}/{r.model}"), (by_project, pname)):
            b = bucket.setdefault(key, {"name": key, "runs": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0})
            b["runs"] += 1
            b["input_tokens"] += r.input_tokens + r.cache_read_tokens + r.cache_write_tokens
            b["output_tokens"] += r.output_tokens
            b["cost_usd"] = round(b["cost_usd"] + (r.cost_usd or 0.0), 6)
        totals["runs"] += 1
        totals["input_tokens"] += r.input_tokens + r.cache_write_tokens
        totals["cache_read_tokens"] += r.cache_read_tokens
        totals["output_tokens"] += r.output_tokens
        if r.cost_usd is None:
            totals["unpriced_runs"] += 1
        else:
            totals["cost_usd"] = round(totals["cost_usd"] + r.cost_usd, 6)
    srt = lambda d: sorted(d.values(), key=lambda x: (-x["cost_usd"], -x["runs"]))  # noqa: E731
    return {"totals": totals, "by_agent": srt(by_agent), "by_model": srt(by_model), "by_project": srt(by_project)}


# ============================================================================ NOVA chat / voice commands
@router.post("/assistant")
def assistant(body: AssistantRequest, request: Request, user: FactoryUser, db: DB):
    """Factory commands from NOVA chat or voice. Never records approvals; see app.factory.assistant."""
    from app.factory.assistant import handle
    ensure_personal_org(db, user)
    return handle(db, user, body.text, request)
