"""NOVA chat / voice commands for the Software Factory: POST /v1/factory/assistant.

Deterministic (no LLM call), so it works offline and costs nothing. It reuses the same route functions as the UI, so
every permission, tenant and gate check applies unchanged. It never records an approval: for "approve ..." it only
returns a link that opens the confirmation dialog, where the user still reviews the version and hash and clicks.
Messages it does not recognise come back with handled=false and NOVA answers them as normal chat.
"""
from __future__ import annotations

import re

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.factory import services
from app.factory.schemas import FeedbackRequest, ProjectCreate
from app.factory.workflow import APPROVER_ROLES, GATE_LABELS, Gate
from app.models import FactoryProject, Membership, User

GATE_TAB = {Gate.REQUIREMENTS: "requirements", Gate.ARCHITECTURE: "architecture", Gate.PROTOTYPE: "prototype",
            Gate.GENERATE_PRODUCTION_CODE: "prototype", Gate.INSTALL_DEPENDENCIES: "qa", Gate.RUN_TESTS: "qa",
            Gate.BUG_FIX: "qa", Gate.DELIVERY: "delivery", Gate.DEPLOY: "deployment"}
# Most specific first: "production code" must win over "code", "bug fix" over "fix".
GATE_WORDS: list[tuple[str, Gate]] = [
    (r"production|development|coding|write (?:the )?code", Gate.GENERATE_PRODUCTION_CODE),
    (r"dependenc|install", Gate.INSTALL_DEPENDENCIES),
    (r"bug ?fix|\bfix", Gate.BUG_FIX),
    (r"\btests?\b|testing", Gate.RUN_TESTS),
    (r"deploy", Gate.DEPLOY),
    (r"deliver|release|package", Gate.DELIVERY),
    (r"prototype|mock ?up", Gate.PROTOTYPE),
    (r"architect|design|database|\bui\b", Gate.ARCHITECTURE),
    (r"requirement|srs|analysis|spec", Gate.REQUIREMENTS),
]
TABS = [(r"requirement|srs|spec", "requirements"), (r"architect|design", "architecture"), (r"prototype|preview", "prototype"),
        (r"development|code|source|files|agents?", "development"), (r"\bqa\b|test", "qa"), (r"bug", "bugs"),
        (r"deliver|download|zip", "delivery"), (r"deploy", "deployment"), (r"activity|audit|log|history", "activity")]
PLATFORM_WORDS = [(r"\bandroid\b|mobile", "Android"), (r"\bios\b|iphone|mobile", "iOS"), (r"tablet|ipad", "Tablet"),
                  (r"desktop", "Desktop"), (r"\bweb\b|website|web ?app|browser|portal", "Web")]

CREATE = re.compile(
    r"^(?:hey nova[, ]*|nova[, ]+)?(?:please |can you |could you |i want (?:you )?to |i need (?:you )?to |let'?s )?"
    r"(?:create|start|build|make|generate|develop)\s+(?:me\s+|us\s+)?(?:an?\s+|the\s+)?(?:new\s+)?"
    r"(?:software\s+|factory\s+)?(?P<what>project|app|application|website|web app|mobile app|system|platform|portal|tool)\b"
    r"(?P<rest>.*)$", re.I | re.S)
DECIDE = re.compile(r"\b(approve|authori[sz]e|accept|reject|sign off on|sign off)\b", re.I)
PENDING = re.compile(r"(pending|waiting|outstanding).{0,30}approv|needs? (?:my )?(?:approval|sign.?off)|anything to approve|"
                     r"what (?:should|do) i (?:approve|review)", re.I)
LIST = re.compile(r"\b(?:list|show|what are|which are)\b.{0,20}\b(?:my |the |all )?(?:factory )?projects\b|^(?:my )?projects\??$", re.I)
HELP = re.compile(r"(?:software )?factory\b.{0,30}\b(?:help|what can|how does|how do)|what can (?:the )?(?:software )?factory do|"
                  r"^factory help$", re.I)
ACTIONS = [
    (re.compile(r"\b(?:start|begin|run|kick off|retry)\b.{0,20}\b(?:development|coding|production code)\b", re.I), "development"),
    (re.compile(r"\b(?:run|start|execute)\b.{0,20}\btests?\b|\brun qa\b", re.I), "tests"),
    (re.compile(r"\b(?:prepare|create|build|make)\b.{0,20}\b(?:delivery|release|package)\b", re.I), "delivery"),
    (re.compile(r"\b(?:run|start|redo|rerun|re-run)\b.{0,20}\b(?:analysis|requirements)\b", re.I), "analysis"),
]
OPEN = re.compile(r"\b(?:open|show|go to|take me to|navigate to|view)\b", re.I)
STATUS = re.compile(r"\b(?:status|progress|how is|how's|where is|update on|state of)\b", re.I)
FACTORY_HINT = re.compile(r"\b(?:project|factory|prototype|srs|requirements|architecture|deploy|delivery|approval)s?\b", re.I)


def _reply(text: str, navigate: str | None = None, go: bool = False, **extra) -> dict:
    """go: open `navigate` right away (the user asked to open/create/decide); otherwise it is only offered."""
    return {"handled": True, "reply": text, "navigate": navigate, "go": go, **extra}


NOT_HANDLED = {"handled": False, "reply": "", "navigate": None, "go": False}


def _stage(s: str) -> str:
    return s.replace("_", " ").lower()


def _projects(db: Session, user: User) -> list[tuple[FactoryProject, str]]:
    rows = db.execute(select(FactoryProject, Membership.role).join(Membership, Membership.org_id == FactoryProject.org_id)
                      .where(Membership.user_id == user.id).order_by(FactoryProject.updated_at.desc())).all()
    return [(p, r) for p, r in rows]


def _match(text: str, projects: list[tuple[FactoryProject, str]]) -> tuple[FactoryProject, str] | None | str:
    """The project the message names (longest name wins); the only project if there is one; else a question."""
    low = " ".join(text.lower().split())
    named = [(p, r) for p, r in projects if p.name and " ".join(p.name.lower().split()) in low]
    if named:
        return max(named, key=lambda pr: len(pr[0].name))
    if len(projects) == 1:
        return projects[0]
    if not projects:
        return "You have no factory projects yet. Say \"create an app for ...\" to start one."
    names = ", ".join(f"**{p.name}**" for p, _ in projects[:8])
    return f"Which project do you mean? You have: {names}."


def _project_url(p: FactoryProject, tab: str = "") -> str:
    return f"/app/factory/projects/{p.id}" + (f"/{tab}" if tab else "")


def _summary(db: Session, p: FactoryProject) -> str:
    from app.factory.api import _pending_gates
    from app.factory.worker import active_job
    parts = [f"**{p.name}** is at *{_stage(p.status)}*."]
    job = active_job(db, p.id)
    if job:
        parts.append(f"The agents are working on {_stage(job.kind)}" + (f" ({job.progress})." if job.progress else "."))
    pending = _pending_gates(db, p)
    if pending:
        parts.append("Waiting for: " + ", ".join(GATE_LABELS[Gate(g)].lower() for g in pending) + ".")
    return " ".join(parts)


def _create(db: Session, user: User, request: Request, m: re.Match, text: str) -> dict:
    from app.factory.api import create_project
    rest = m.group("rest").strip(" .!?:,-")
    named = re.search(r"\b(?:called|named|titled)\s+[\"'“]?(.{2,60}?)"
                      r"(?=[\"'”,.:;!?\n]|\s+(?:for|that|which|to|with|where)\b|$)", rest, re.I)
    about = re.sub(r"^(?:for|that|which|to|where|so that|about)\s+", "", rest, flags=re.I).strip()
    if named:
        name = named.group(1).strip()
    elif about:
        words = re.sub(r"[^\w\s-]", "", about).split()[:5]
        name = " ".join(w.capitalize() if w.islower() else w for w in words)
    else:
        return _reply("Sure. What should the app do? For example: \"create an app for clinic appointment booking "
                      "with patient reminders\". You can also use the form.", "/app/factory/new", go=True)
    if len(name) < 2:
        name = "New project"
    platforms = []
    for pat, plat in PLATFORM_WORDS:
        if re.search(pat, text, re.I) and plat not in platforms:
            platforms.append(plat)
    try:
        out = create_project(ProjectCreate(name=name[:200], description=text.strip()[:20000], platforms=platforms or ["Web"]),
                             request, user, db)
    except HTTPException as e:
        return _reply(f"I couldn't create it: {e.detail}")
    return _reply(f"Created **{out['name']}** ({', '.join(out['platforms'])}). The Project Manager and Business Analyst "
                  "are drafting the plan and requirements now; I'll need your approval before anything is designed.",
                  f"/app/factory/projects/{out['id']}", go=True, project_id=out["id"])


def _decide(db: Session, text: str, target: tuple[FactoryProject, str]) -> dict:
    from app.factory.api import _pending_gates
    p, role = target
    pending = [Gate(g) for g in _pending_gates(db, p)]
    gate = next((g for pat, g in GATE_WORDS if re.search(pat, text, re.I)), None)
    if gate is None:
        if len(pending) != 1:
            return _reply(_summary(db, p) if pending else f"{_summary(db, p)} Nothing is waiting for approval.")
        gate = pending[0]
    url = _project_url(p, GATE_TAB[gate])
    if gate not in pending:
        state = "already approved for the current version" if services.gate_approved(db, p.id, gate) \
            else "not open at this stage"
        return _reply(f"The {GATE_LABELS[gate].lower()} for **{p.name}** is {state}. {_summary(db, p)}", url)
    if role not in APPROVER_ROLES:
        return _reply(f"The {GATE_LABELS[gate].lower()} for **{p.name}** needs an owner or admin; your role is {role}.", url)
    subj = services.gate_subject(db, p.id, gate) or {}
    return _reply(f"I opened the **{GATE_LABELS[gate]}** for **{p.name}**: {subj.get('kind')} version {subj.get('version')}, "
                  f"hash `{str(subj.get('sha256', ''))[:12]}`. Please review it, tick the confirmation and press the button. "
                  "I can't approve on your behalf.", f"{url}?decide={gate}", go=True, decide={"project_id": str(p.id), "gate": str(gate)})


def _action(db: Session, user: User, kind: str, target: tuple[FactoryProject, str]) -> dict:
    from app.factory import api
    p, _ = target
    try:
        if kind == "development":
            api.start_development(p.id, user, db)
            msg, tab = "Development started: the developer, review, security, QA and documentation agents are on it.", "development"
        elif kind == "tests":
            api.run_tests(p.id, user, db)
            msg, tab = "Tests started in the sandbox. I'll report only what actually ran.", "qa"
        elif kind == "delivery":
            api.prepare_delivery(p.id, user, db)
            msg, tab = "The Release Manager is packaging the delivery.", "delivery"
        else:
            api.run_analysis(p.id, FeedbackRequest(), user, db)
            msg, tab = "Requirements analysis started.", "requirements"
    except HTTPException as e:
        return _reply(f"I can't do that for **{p.name}** yet: {e.detail}", _project_url(p))
    return _reply(f"**{p.name}**: {msg}", _project_url(p, tab), go=True)


def handle(db: Session, user: User, text: str, request: Request) -> dict:
    t = " ".join(text.strip().split())
    if not t:
        return NOT_HANDLED
    if HELP.search(t):
        return _reply("In the Software Factory I can: **create an app** (\"build me an app for ...\"), **list your projects**, "
                      "give a project's **status**, tell you **what needs your approval**, **open** a page (\"open HRMS "
                      "prototype\"), **start development**, **run tests** or **prepare the delivery** once they are "
                      "authorized. For approvals I open the review dialog; you confirm with a click.", "/app/factory")
    m = CREATE.search(t)
    if m and not DECIDE.search(t):
        return _create(db, user, request, m, t)

    projects = _projects(db, user)
    if PENDING.search(t):
        waiting = []
        for p, role in projects:
            from app.factory.api import _pending_gates
            for g in _pending_gates(db, p):
                waiting.append(f"- **{p.name}**: {GATE_LABELS[Gate(g)]}" + ("" if role in APPROVER_ROLES else " (needs an owner or admin)"))
        if not waiting:
            return _reply("Nothing is waiting for your approval right now.", "/app/factory")
        return _reply("Waiting for approval:\n" + "\n".join(waiting), "/app/factory")
    if LIST.search(t):
        if not projects:
            return _reply("You have no factory projects yet. Say \"create an app for ...\" to start one.", "/app/factory")
        return _reply("Your projects:\n" + "\n".join(f"- **{p.name}**: {_stage(p.status)}" for p, _ in projects[:20]),
                      "/app/factory/projects")

    decide, action = DECIDE.search(t), next((k for rx, k in ACTIONS if rx.search(t)), None)
    opener, status = OPEN.search(t), STATUS.search(t)
    if not (decide or action or opener or status):
        return NOT_HANDLED
    # Only claim the message when it is clearly about a factory project; "open the window" stays normal chat.
    named = any(p.name and p.name.lower() in t.lower() for p, _ in projects)
    if not named and not FACTORY_HINT.search(t):
        return NOT_HANDLED
    target = _match(t, projects)
    if isinstance(target, str):
        return _reply(target, "/app/factory/projects")
    if target is None:
        return NOT_HANDLED
    if decide:
        return _decide(db, t, target)
    if action:
        return _action(db, user, action, target)
    p, _ = target
    if opener:
        tab = next((tab for pat, tab in TABS if re.search(pat, t, re.I)), "")
        return _reply(f"Opening **{p.name}**{(' ' + tab) if tab else ''}. {_summary(db, p)}", _project_url(p, tab), go=True)
    return _reply(_summary(db, p), _project_url(p))

