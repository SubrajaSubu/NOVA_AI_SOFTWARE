"""Deterministic generators used when no AI model is configured.

They infer business modules from the project description with simple keyword rules. The output is meant to make
the pipeline demonstrable end-to-end, not to replace the AI agents.
"""
from __future__ import annotations

import re

from .outputs import (
    Actor, Animation, ArchitectureOutput, Motion, Component, DesignTokens, Endpoint, Entity, EntityField, Integration, Module,
    PComponent, PField, PItem, PNav, PrototypeOutput, PScreen, PTheme, Requirement, ScreenSpec, SRSOutput,
    StackChoice, TestCase, TestPlanOutput, UIDesignOutput, UserFlow, UserStory,
)

# keyword -> (module name, entity name, extra fields)
_F = EntityField
DOMAIN = {
    "attendance": ("Attendance", "AttendanceRecord", [
        _F(name="work_date", type="date", required=True, description="Day of attendance"),
        _F(name="check_in", type="string", required=False, description="Check-in time (HH:MM)"),
        _F(name="check_out", type="string", required=False, description="Check-out time (HH:MM)")]),
    "leave": ("Leave Requests", "LeaveRequest", [
        _F(name="leave_type", type="string", required=True, description="Annual, sick, unpaid..."),
        _F(name="start_date", type="date", required=True, description="First day of leave"),
        _F(name="end_date", type="date", required=True, description="Last day of leave")]),
    "approval": ("Approvals", "Approval", [
        _F(name="requested_by", type="string", required=True, description="Requester"),
        _F(name="decision_note", type="text", required=False, description="Approver comment")]),
    "employee": ("Employees", "Employee", [
        _F(name="email", type="string", required=True, description="Work email"),
        _F(name="department", type="string", required=False, description="Department")]),
    "payslip": ("Payslips", "Payslip", [
        _F(name="period", type="string", required=True, description="Pay period, e.g. 2026-11"),
        _F(name="net_amount", type="number", required=True, description="Net pay")]),
    "customer": ("Customers", "Customer", [
        _F(name="email", type="string", required=True, description="Contact email"),
        _F(name="phone", type="string", required=False, description="Phone number")]),
    "order": ("Orders", "Order", [
        _F(name="amount", type="number", required=True, description="Order total"),
        _F(name="order_date", type="date", required=True, description="Order date")]),
    "invoice": ("Invoices", "Invoice", [
        _F(name="amount", type="number", required=True, description="Invoice amount"),
        _F(name="due_date", type="date", required=True, description="Due date")]),
    "payment": ("Payments", "Payment", [
        _F(name="amount", type="number", required=True, description="Amount paid"),
        _F(name="paid_on", type="date", required=True, description="Payment date")]),
    "expense": ("Expenses", "Expense", [
        _F(name="amount", type="number", required=True, description="Amount"),
        _F(name="spent_on", type="date", required=True, description="Date of expense")]),
    "product": ("Products", "Product", [
        _F(name="price", type="number", required=True, description="Unit price"),
        _F(name="sku", type="string", required=False, description="Stock keeping unit")]),
    "inventory": ("Inventory", "InventoryItem", [
        _F(name="quantity", type="integer", required=True, description="Units on hand"),
        _F(name="location", type="string", required=False, description="Warehouse location")]),
    "task": ("Tasks", "Task", [
        _F(name="priority", type="string", required=False, description="Low, Medium, High"),
        _F(name="due_date", type="date", required=False, description="Due date")]),
    "ticket": ("Tickets", "Ticket", [
        _F(name="priority", type="string", required=False, description="Low, Medium, High"),
        _F(name="reporter", type="string", required=True, description="Who raised it")]),
    "appointment": ("Appointments", "Appointment", [
        _F(name="scheduled_at", type="datetime", required=True, description="Date and time"),
        _F(name="with_person", type="string", required=True, description="Who the appointment is with")]),
    "booking": ("Bookings", "Booking", [
        _F(name="scheduled_at", type="datetime", required=True, description="Booked slot"),
        _F(name="guests", type="integer", required=False, description="Number of guests")]),
    "student": ("Students", "Student", [
        _F(name="email", type="string", required=True, description="Email"),
        _F(name="grade", type="string", required=False, description="Grade / class")]),
    "course": ("Courses", "Course", [
        _F(name="code", type="string", required=True, description="Course code"),
        _F(name="credits", type="integer", required=False, description="Credits")]),
    "patient": ("Patients", "Patient", [
        _F(name="date_of_birth", type="date", required=True, description="Date of birth"),
        _F(name="phone", type="string", required=False, description="Phone number")]),
}

STOP = {"a", "an", "the", "app", "application", "system", "platform", "mobile", "web", "employee", "with", "for",
        "and", "of", "to", "management", "managing", "simple", "basic"}


def _pascal(words: str) -> str:
    return "".join(w.capitalize() for w in re.findall(r"[A-Za-z0-9]+", words)) or "Record"


def _snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _plural(snake: str) -> str:
    if snake.endswith("y") and not snake.endswith(("ay", "ey", "oy", "uy")):
        return snake[:-1] + "ies"
    if snake.endswith(("s", "x", "ch", "sh")):
        return snake + "es"
    return snake + "s"


def infer_entities(description: str, fallback: bool = True) -> list[tuple[Module, Entity]]:
    text = description.lower()
    hits: list[tuple[int, str]] = []
    for kw in DOMAIN:
        m = re.search(r"\b(?<!in )order" if kw == "order" else rf"\b{kw}", text)
        if m:
            hits.append((m.start(), kw))
    hits.sort()
    chosen = [kw for _, kw in hits][:6]

    result: list[tuple[Module, Entity]] = []
    for kw in chosen:
        module_name, entity_name, extra = DOMAIN[kw]
        result.append(_build(module_name, entity_name, extra, label="name" if kw in {
            "employee", "customer", "student", "patient", "product", "course"} else "title"))

    if not result and fallback:
        # Fall back to "... with X, Y and Z" phrases.
        m = re.search(r"\b(?:with|including|for|to manage|featuring)\b(.+)", text)
        parts = re.split(r",|\band\b|/|&", m.group(1) if m else "")
        for part in parts:
            words = [w for w in re.findall(r"[a-z]+", part) if w not in STOP][:2]
            if not words:
                continue
            entity_name = _pascal(" ".join(words))
            if entity_name.endswith("s") and len(entity_name) > 3:
                entity_name = entity_name[:-1]
            module_name = " ".join(w.capitalize() for w in words)
            if any(e.name == entity_name for _, e in result):
                continue
            result.append(_build(module_name, entity_name, [], "title"))
            if len(result) >= 5:
                break
    if not result and fallback:
        result.append(_build("Records", "Record", [], "title"))
    return result


PERSON_KWS = {"employee", "customer", "student", "patient", "product", "course"}


def keyword_for(text: str) -> str | None:
    text = text.lower()
    for kw in DOMAIN:
        if re.search(rf"\b{kw}", text):
            return kw
    return None


def entity_for_module(module: Module) -> Entity:
    """Map an SRS module (possibly edited by the owner) to a data entity."""
    kw = keyword_for(module.name)
    if kw:
        _, entity_name, extra = DOMAIN[kw]
        return _build(module.name, entity_name, extra, "name" if kw in PERSON_KWS else "title")[1]
    words = [w for w in re.findall(r"[A-Za-z]+", module.name) if w.lower() not in STOP][:3] or ["Record"]
    entity_name = _pascal(" ".join(words))
    if entity_name.endswith("s") and not entity_name.endswith("ss") and len(entity_name) > 3:
        entity_name = entity_name[:-1]
    return _build(module.name, entity_name, [], "title")[1]


def _build(module_name: str, entity_name: str, extra: list[EntityField], label: str) -> tuple[Module, Entity]:
    fields = [
        EntityField(name=label, type="string", required=True, description=f"{label.capitalize()} of the record"),
        *extra,
        EntityField(name="status", type="string", required=False, description="Workflow status"),
        EntityField(name="notes", type="text", required=False, description="Free-text notes"),
    ]
    table = _plural(_snake(entity_name))
    return (Module(name=module_name, description=f"Create, view, update and track {module_name.lower()}."),
            Entity(name=entity_name, table=table, description=f"A record in {module_name}.", fields=fields))


# ---------------------------------------------------------------- generators

def srs(project, previous: SRSOutput | None = None, feedback: str = "") -> SRSOutput:
    if previous is not None and feedback:
        return _revise_srs(previous, feedback)
    pairs = infer_entities(project.description or project.name)
    frs, stories = [AUTH_REQUIREMENT.model_copy(deep=True)], [AUTH_STORY.model_copy(deep=True)]
    n = 2
    for module, entity in pairs:
        req = Requirement(
            id=f"FR-{n:03d}", title=f"Manage {module.name.lower()}", priority="Must",
            description=f"Users can create, list, view, edit and delete {module.name.lower()}.",
            acceptance_criteria=[
                f"A user can create a {entity.name} with all required fields; missing fields show a validation error.",
                f"Created {module.name.lower()} appear in the list immediately.",
                f"A user can edit and delete an existing {entity.name}.",
                f"Requesting a {entity.name} that does not exist returns a not-found error.",
            ])
        frs.append(req)
        stories.append(UserStory(id=f"US-{n:03d}", role="employee", goal=f"manage {module.name.lower()}",
                                 benefit="I can keep the information accurate and up to date", requirement_ids=[req.id]))
        n += 1
    frs.append(Requirement(id=f"FR-{n:03d}", title="Dashboard overview", priority="Should",
                           description="A home dashboard summarises record counts per module.",
                           acceptance_criteria=["The dashboard shows one count per module.",
                                                "Each count links to the module list."]))
    if project.erp and project.erp.lower() not in ("none", ""):
        n += 1
        frs.append(Requirement(id=f"FR-{n:03d}", title=f"{project.erp} integration", priority="Could",
                               description=f"Synchronise master data with {project.erp} through an adapter.",
                               acceptance_criteria=["The integration runs against a mock until live credentials are approved.",
                                                    "Integration status is visible to administrators."]))
    nfrs = [
        Requirement(id="NFR-001", title="Security", priority="Must",
                    description="Authenticated access, role-based authorization, input validation.",
                    acceptance_criteria=["Invalid input is rejected with a 422 response.", "Secrets are never stored in source code."]),
        Requirement(id="NFR-002", title="Performance", priority="Should",
                    description="List and detail pages respond quickly under normal load.",
                    acceptance_criteria=["API list endpoints respond within 500 ms for 1,000 records."]),
        Requirement(id="NFR-003", title="Responsive & accessible UI", priority="Must",
                    description="Works on the selected platforms; WCAG 2.1 AA contrast and keyboard navigation.",
                    acceptance_criteria=["Layouts adapt from 360px to 1440px width.", "All form fields have labels."]),
    ]
    return SRSOutput(
        summary=project.description or project.name,
        actors=[Actor(name="Employee", description="Primary user who records and views information."),
                Actor(name="Manager", description="Reviews and approves submissions."),
                Actor(name="Administrator", description="Manages configuration and integrations.")],
        modules=[m for m, _ in pairs],
        functional_requirements=frs, non_functional_requirements=nfrs, user_stories=stories,
        assumptions=["Single organisation (no multi-tenancy) for the first release.",
                     "English UI for the first release.",
                     "Generated in offline template mode: review carefully or configure Claude for a full analysis."],
        open_questions=["Who may sign in: anyone with a company email domain, or only invited users?",
                        "What are the exact roles and approval rules?",
                        "What are the hosting, data-residency and backup requirements?",
                        "Which reports are required at launch?"],
    )


AUTH_REQUIREMENT = Requirement(
    id="FR-001", title="Sign in with an emailed one-time code", priority="Must",
    description="Users sign in without a password: they enter their email address, receive a 6-digit code by email "
                "and enter it to open the app. Every page and API requires a signed-in user.",
    acceptance_criteria=[
        "Entering an email address and choosing 'Send code' emails a 6-digit code to that address.",
        "The code expires after 10 minutes and works only once.",
        "After 5 wrong codes the user must ask for a new code.",
        "A new code can be requested after 30 seconds ('Resend code').",
        "The response is the same whether or not the email may sign in, so it never reveals who has an account.",
        "Signed-in sessions expire after 12 hours; 'Sign out' ends the session immediately.",
        "Opening any page or API without signing in leads to the sign-in screen (API: 401).",
    ])
AUTH_STORY = UserStory(id="US-001", role="user", goal="sign in with a code sent to my email",
                       benefit="I do not have to remember a password and my data stays protected", requirement_ids=["FR-001"])
AUTH_WORDS = re.compile(r"\b(otp|one[- ]time|login|log in|sign[- ]?in|authentication|2fa|verification code)\b", re.I)


def ensure_auth(out: SRSOutput) -> SRSOutput:
    """Every generated app signs users in with an emailed one-time code."""
    if any(AUTH_WORDS.search(f"{r.title} {r.description}") for r in out.functional_requirements):
        return out
    numbers = [int(m.group(1)) for r in out.functional_requirements if (m := re.match(r"FR-(\d+)", r.id))]
    req = AUTH_REQUIREMENT.model_copy(deep=True, update={"id": f"FR-{max(numbers, default=0) + 1:03d}"})
    out.functional_requirements.insert(0, req)
    story_numbers = [int(m.group(1)) for u in out.user_stories if (m := re.match(r"US-(\d+)", u.id))]
    out.user_stories.insert(0, AUTH_STORY.model_copy(deep=True, update={
        "id": f"US-{max(story_numbers, default=0) + 1:03d}", "requirement_ids": [req.id]}))
    return out


def _revise_srs(prev: SRSOutput, feedback: str) -> SRSOutput:
    out = ensure_auth(prev.model_copy(deep=True))
    numbers = [int(m.group(1)) for r in out.functional_requirements if (m := re.match(r"FR-(\d+)", r.id))]
    n = max(numbers, default=0) + 1
    known = {m.name.lower() for m in out.modules}
    for module, entity in infer_entities(feedback, fallback=False):
        if module.name.lower() in known:
            continue
        out.modules.append(module)
        req = Requirement(id=f"FR-{n:03d}", title=f"Manage {module.name.lower()}", priority="Must",
                          description=f"Users can create, list, view, edit and delete {module.name.lower()}.",
                          acceptance_criteria=[f"A user can create a {entity.name} with all required fields.",
                                               f"Created {module.name.lower()} appear in the list immediately."])
        out.functional_requirements.append(req)
        out.user_stories.append(UserStory(id=f"US-{n:03d}", role="employee", goal=f"manage {module.name.lower()}",
                                          benefit="the new need is covered", requirement_ids=[req.id]))
        n += 1
    numbers = [int(m.group(1)) for r in out.functional_requirements if (m := re.match(r"FR-(\d+)", r.id))]
    n = max(numbers, default=0) + 1
    out.functional_requirements.append(Requirement(
        id=f"FR-{n:03d}", title="Owner change request", priority="Must", description=feedback,
        acceptance_criteria=["The requested change is reflected in the design and prototype.",
                             "The owner confirms the change during prototype review."]))
    note = "Offline mode recorded the change request as written; configure Claude for a full re-analysis."
    if note not in out.assumptions:
        out.assumptions.append(note)
    return out


def architecture(project, srs_out: SRSOutput) -> ArchitectureOutput:
    entities, seen = [], set()
    for module in srs_out.modules:  # follows the SRS, including the owner's edits
        e = entity_for_module(module)
        if e.table not in seen:
            seen.add(e.table)
            entities.append(e)
    if not entities:
        entities = [e for _, e in infer_entities(project.description or project.name)]
    endpoints = []
    for e in entities:
        base = f"/api/{e.table}"
        endpoints += [
            Endpoint(method="GET", path=base, summary=f"List {e.table}", entity=e.name),
            Endpoint(method="POST", path=base, summary=f"Create {e.name}", entity=e.name),
            Endpoint(method="GET", path=base + "/{id}", summary=f"Get {e.name}", entity=e.name),
            Endpoint(method="PUT", path=base + "/{id}", summary=f"Update {e.name}", entity=e.name),
            Endpoint(method="DELETE", path=base + "/{id}", summary=f"Delete {e.name}", entity=e.name),
        ]
    erp = project.erp and project.erp.lower() not in ("none", "")
    return ArchitectureOutput(
        overview=("Three-tier web application: a responsive React SPA calls a FastAPI REST backend that persists to a "
                  "relational database. The SPA is installable (PWA) so it also serves phone and tablet users; native "
                  "mobile clients can be added later against the same API."),
        stack=[StackChoice(layer="Frontend", technology="React + TypeScript (Vite)", rationale="Fast iteration, typed UI, responsive layouts."),
               StackChoice(layer="Backend", technology="Python + FastAPI", rationale="Typed request validation and automatic OpenAPI docs."),
               StackChoice(layer="Database", technology="SQLite (dev) / PostgreSQL (prod)", rationale="Zero-setup locally, robust in production."),
               StackChoice(layer="Testing", technology="pytest + Playwright", rationale="API tests and browser end-to-end tests.")],
        components=[Component(name="Web client", responsibility="Screens, forms, validation and navigation."),
                    Component(name="REST API", responsibility="CRUD endpoints, validation, error handling."),
                    Component(name="Persistence", responsibility="Schema and data access.")]
                   + ([Component(name="ERP adapter", responsibility=f"Isolates {project.erp} calls behind an interface.")] if erp else []),
        entities=entities, endpoints=endpoints,
        integrations=[Integration(name=project.erp, approach="Adapter interface with a mock implementation; live client added after credentials are approved.", mocked=True)] if erp else [],
        non_functional=["Input validation on every endpoint.", "CORS restricted to the web client origin.",
                        "Structured logging with request ids.", "Database migrations are versioned."],
        risks=["Requirements were inferred from a short description (offline mode).",
               "Authentication is not yet specified and is stubbed."],
        trade_offs=["A responsive web app (PWA) covers mobile and tablet first; native apps would give deeper device access at higher cost."],
    )


STYLE_PRESETS = {
    "Modern gradient": dict(primary="#6366f1", secondary="#ec4899", background="#f6f7fb", surface="#ffffff", text="#111827",
                            muted="#6b7280", gradient="linear-gradient(135deg,#6366f1 0%,#a855f7 50%,#ec4899 100%)",
                            font="Inter, system-ui, sans-serif", radius=16),
    "Glassmorphism": dict(primary="#4f46e5", secondary="#06b6d4", background="#e0e7ff", surface="rgba(255,255,255,0.62)",
                          text="#0f172a", muted="#475569", gradient="linear-gradient(135deg,#a5b4fc 0%,#f0abfc 50%,#67e8f9 100%)",
                          font="Inter, system-ui, sans-serif", radius=20),
    "Minimal": dict(primary="#111827", secondary="#6b7280", background="#ffffff", surface="#fafafa", text="#111827",
                    muted="#6b7280", gradient="linear-gradient(135deg,#111827 0%,#374151 100%)",
                    font="Inter, system-ui, sans-serif", radius=8),
    "Playful": dict(primary="#ea580c", secondary="#0d9488", background="#fff7ed", surface="#ffffff", text="#1f2937",
                    muted="#6b7280", gradient="linear-gradient(135deg,#f97316 0%,#facc15 50%,#14b8a6 100%)",
                    font="Poppins, Nunito, system-ui, sans-serif", radius=22),
    "Corporate": dict(primary="#1d4ed8", secondary="#0f766e", background="#f1f5f9", surface="#ffffff", text="#0f172a",
                      muted="#64748b", gradient="linear-gradient(135deg,#1e3a8a 0%,#1d4ed8 100%)",
                      font="Segoe UI, Roboto, system-ui, sans-serif", radius=10),
    "Dark neon": dict(primary="#22d3ee", secondary="#e879f9", background="#0b0f1a", surface="#141a2b", text="#e5e7eb",
                      muted="#94a3b8", gradient="linear-gradient(135deg,#22d3ee 0%,#818cf8 50%,#e879f9 100%)",
                      font="Inter, system-ui, sans-serif", radius=14, dark=True),
}

ICONS = {"attendance": "⏱️", "leave": "🏖️", "approval": "✅", "employee": "👥", "payslip": "💰", "customer": "🤝",
         "order": "🛒", "invoice": "🧾", "payment": "💳", "expense": "💸", "product": "📦", "inventory": "🏷️",
         "task": "📝", "ticket": "🎫", "appointment": "📅", "booking": "🛎️", "student": "🎓", "course": "📚", "patient": "🩺"}
PHOTOS = {"attendance": "office clock", "leave": "beach vacation", "approval": "manager signing document",
          "employee": "diverse team office", "payslip": "finance calculator", "customer": "business handshake",
          "order": "online shopping", "invoice": "invoice paperwork", "payment": "card payment", "expense": "receipts",
          "product": "product packaging", "inventory": "warehouse shelves", "task": "planning board",
          "ticket": "help desk", "appointment": "calendar planner", "booking": "hotel reception",
          "student": "students classroom", "course": "online learning laptop", "patient": "doctor patient"}


def _entity_kw(e: Entity) -> str | None:
    return next((kw for kw, (_, name, _) in DOMAIN.items() if name == e.name), None) or keyword_for(e.table)


def _icon(e: Entity) -> str:
    return ICONS.get(_entity_kw(e) or "", "✨")


def _photo(e: Entity) -> str:
    return PHOTOS.get(_entity_kw(e) or "", _title(e.table).lower())


def ui_design(project, arch: ArchitectureOutput, prefs: dict | None = None) -> UIDesignOutput:
    prefs = prefs or {}
    style = prefs.get("style", "Modern gradient")
    p = dict(STYLE_PRESETS.get(style, STYLE_PRESETS["Modern gradient"]))
    dark = bool(prefs.get("dark_mode")) or p.get("dark", False)
    if dark and not p.get("dark"):
        p.update(background="#0f1222", surface="#181c30", text="#e5e7eb", muted="#9ca3af")
    level = prefs.get("animations", "subtle")
    imagery = prefs.get("imagery", "photos")
    screens = [ScreenSpec(id="login", name="Sign in", purpose="Ask for the user's email and send a one-time code.",
                          platform_notes="Full-width form on mobile; split hero on desktop. Email keyboard on phones.",
                          key_elements=["Hero image", "Email", "Send code button", "'No password needed' hint"]),
               ScreenSpec(id="verify", name="Enter code", purpose="Check the 6-digit code emailed to the user.",
                          platform_notes="Numeric keypad and one-time-code autofill on phones; paste fills all boxes.",
                          key_elements=["6 code boxes", "Email it was sent to", "Verify & sign in button",
                                        "Resend code (30 s countdown)", "Use a different email"]),
               ScreenSpec(id="dashboard", name="Dashboard", purpose="Overview of all modules.",
                          platform_notes="Cards stack in one column on phones.", key_elements=["Gradient greeting hero", "Module stats", "Activity chart", "Recent activity"])]
    for e in arch.entities:
        screens.append(ScreenSpec(id=f"{e.table}-list", name=f"{_title(e.table)} list", purpose=f"Browse {e.table.replace('_', ' ')}.",
                                  platform_notes="Table on desktop, cards on mobile.", key_elements=["Search", "Table", "New button"]))
        screens.append(ScreenSpec(id=f"{e.table}-form", name=f"New {_words(e.name)}", purpose=f"Create a {_words(e.name)}.",
                                  platform_notes="Single column form.", key_elements=[f.name.replace('_', ' ') for f in e.fields]))
    screens.append(ScreenSpec(id="settings", name="Profile & settings", purpose="Profile and preferences.",
                              platform_notes="", key_elements=["Avatar", "Name", "Notifications toggle"]))
    anims = []
    if level != "none":
        anims = [Animation(name="Page transition", element="Screen", trigger="Navigation", description="Fade and rise 8px."),
                 Animation(name="Code box focus", element="One-time code boxes", trigger="Typing", description="Active box glows; wrong code shakes gently."),
                 Animation(name="Hover lift", element="Cards, buttons", trigger="Hover / focus", description="Lift 2px with a soft shadow."),
                 Animation(name="Press", element="Buttons", trigger="Click", description="Scale to 0.97.")]
    if level == "rich":
        anims += [Animation(name="Staggered entrance", element="Cards and list rows", trigger="Screen load", description="Each item fades in 60ms after the previous."),
                  Animation(name="Count-up", element="Statistics", trigger="Screen load", description="Numbers count up from 0."),
                  Animation(name="Chart grow", element="Bar chart", trigger="Screen load", description="Bars grow from the baseline."),
                  Animation(name="Floating hero", element="Hero image", trigger="Idle", description="Slow 6s float and gradient shift."),
                  Animation(name="Skeleton shimmer", element="Images and data", trigger="While loading", description="Shimmering placeholder.")]
    return UIDesignOutput(
        design_tokens=DesignTokens(primary=p["primary"], secondary=p["secondary"], background=p["background"], surface=p["surface"],
                                   text=p["text"], muted=p["muted"], danger="#dc2626", success="#16a34a", font_family=p["font"],
                                   radius_px=p["radius"], spacing_px=8, gradient=p["gradient"], dark_mode=dark),
        screens=screens,
        user_flows=[UserFlow(name="Sign in with an email code",
                             steps=["Open the app", "Enter work email", "Tap 'Send code'", "Open the email and read the 6-digit code",
                                    "Enter the code", "Land on the dashboard"])]
                   + [UserFlow(name=f"Create {_words(e.name)}", steps=["Open dashboard", f"Open {_title(e.table)}",
                                                                       "Click New", "Fill the form", "Save", "See it in the list"])
                      for e in arch.entities]
                   + [UserFlow(name="Sign out", steps=["Open Profile & settings", "Tap 'Sign out'", "Back on the sign-in screen"])],
        accessibility=["Text contrast at least 4.5:1.", "Every input has a visible label.",
                       "All actions reachable by keyboard; visible focus ring.",
                       "All motion is disabled when the user prefers reduced motion."],
        responsive_rules=["< 640px: single column, bottom navigation.", "640-1024px (tablet): two columns.",
                          "> 1024px: sidebar navigation and data tables."],
        visual_style=(f"{style}{' in dark mode' if dark else ''}: generous whitespace, large rounded cards (radius {p['radius']}px), "
                      f"a bold gradient hero, soft layered shadows and {'photography' if imagery == 'photos' else 'emoji icons and illustrations'} "
                      f"to make each module recognisable. {prefs.get('brand_notes') or ''}").strip(),
        motion=Motion(level=level, duration_ms={"none": 0, "subtle": 220, "rich": 420}[level], easing="cubic-bezier(.2,.8,.2,1)",
                      principles=["Motion explains changes, never delays the user.", "Respect prefers-reduced-motion."]),
        animations=anims,
        imagery=(["Bright, authentic workplace photography with people.", "Consistent warm colour grading.",
                  "Photos are placeholders in the prototype; licence final images before release."]
                 if imagery == "photos" else ["Emoji / line icons for every module.", "Flat illustrations for empty states."]),
    )


def prototype(project, arch: ArchitectureOutput, ui: UIDesignOutput, feedback: str = "", prefs: dict | None = None) -> PrototypeOutput:
    prefs = prefs or {}
    t = ui.design_tokens
    photos = prefs.get("imagery", "photos") == "photos"
    img = (lambda subject: subject) if photos else (lambda subject: "")
    screens = [
        PScreen(id="login", title="Sign in", description="Enter your email to get a sign-in code.", components=[
            _c("hero", title=project.name, text="Everything your team needs, in one place.", image=img("team collaborating bright office")),
            _c("form", title="Sign in", text="Send code",
               fields=[PField(label="Work email", kind="email", placeholder="you@company.com", options=[])], target="verify"),
            _c("text", text="🔒 No password needed. We email you a 6-digit code that works once and expires in 10 minutes.")]),
        PScreen(id="verify", title="Enter code", description="Check the code emailed to the user.", components=[
            _c("otp", title="Check your email ✉️", text="Enter the 6-digit code we sent you. It expires in 10 minutes.",
               target="dashboard", items=[PItem(label="Use a different email", value="secondary", target="login")])]),
    ]
    dash_items = [PItem(label=_title(e.table), value=str(12 + i * 7), target=f"{e.table}-list", icon=_icon(e))
                  for i, e in enumerate(arch.entities)]
    dashboard = [
        _c("hero", title="Good morning, Alex 👋", text=f"Here is what's happening in {project.name} today.",
           items=[PItem(label=f"New {_words(arch.entities[0].name)}", value="primary", target=f"{arch.entities[0].table}-form")] if arch.entities else [],
           image=img("modern workplace")),
        _c("stats", items=dash_items),
        _c("chart", title="Activity this week", text="Bar chart of new records per day"),
        _c("list", title="Recent activity", items=[PItem(label=f"New {_words(e.name)} created", value=f"{2 + i}h ago",
                                                         target=f"{e.table}-list", icon=_icon(e)) for i, e in enumerate(arch.entities[:4])]),
    ]
    if photos:
        dashboard.append(_c("gallery", title="Highlights", items=[PItem(label=_title(e.table), value="", target=f"{e.table}-list",
                                                                        image=_photo(e), icon=_icon(e)) for e in arch.entities[:6]]))
    screens.append(PScreen(id="dashboard", title="Dashboard", description="Overview", components=dashboard))
    for e in arch.entities:
        visible = [f for f in e.fields if f.type != "text"][:4]
        rows = [[_sample(f, i) for f in visible] for i in range(4)]
        screens.append(PScreen(id=f"{e.table}-list", title=_title(e.table), description=e.description, components=[
            _c("header", title=f"{_icon(e)} {_title(e.table)}", text=e.description),
            *([_c("card", title=f"{_title(e.table)} at a glance", text="Track, update and approve everything in one place.",
                  image=_photo(e))] if photos else []),
            _c("buttons", items=[PItem(label=f"+ New {_words(e.name)}", value="primary", target=f"{e.table}-form")]),
            _c("table", columns=[f.name.replace("_", " ").capitalize() for f in visible], rows=rows, target=f"{e.table}-form"),
        ]))
        screens.append(PScreen(id=f"{e.table}-form", title=f"New {_words(e.name)}", description="", components=[
            _c("header", title=f"New {_words(e.name)}", text="Fields marked * are required."),
            _c("form", title="Details", fields=[PField(label=f.name.replace("_", " ").capitalize() + (" *" if f.required else ""),
                                                       kind=_kind(f), placeholder=f.description, options=["Open", "In progress", "Done"] if f.name == "status" else [])
                                                for f in e.fields], target=f"{e.table}-list"),
        ]))
    screens.append(PScreen(id="settings", title="Profile & settings", description="", components=[
        _c("card", title="Alex Morgan", text="alex.morgan@company.com · Administrator", image=img("professional portrait")),
        _c("form", title="Preferences", text="Save", fields=[PField(label="Display name", kind="text", placeholder="Alex Morgan", options=[]),
                                                             PField(label="Email notifications", kind="checkbox", placeholder="", options=[])],
           target="dashboard"),
        _c("buttons", items=[PItem(label="Sign out", value="secondary", target="login")]),
    ]))
    if feedback:
        screens[2].components.insert(1, _c("card", title="Revision note", text=f"Updated per feedback: {feedback}"))
    return PrototypeOutput(
        app_name=project.name,
        theme=PTheme(primary=t.primary, background=t.background, surface=t.surface, text=t.text, muted=t.muted, radius=t.radius_px,
                     gradient=t.gradient, font_family=t.font_family, dark=t.dark_mode,
                     style=prefs.get("style", "Modern gradient").lower().replace(" ", "-"), motion=ui.motion.level),
        navigation=[PNav(label="🏠 Dashboard", target="dashboard")]
                   + [PNav(label=f"{_icon(e)} {_title(e.table)}", target=f"{e.table}-list") for e in arch.entities]
                   + [PNav(label="⚙️ Settings", target="settings")],
        start_screen="login", screens=screens)


def test_plan(srs_out: SRSOutput, arch: ArchitectureOutput, project) -> TestPlanOutput:
    auth_req = next((r.id for r in srs_out.functional_requirements if AUTH_WORDS.search(f"{r.title} {r.description}")), None)
    rid_auth = [auth_req] if auth_req else []
    cases = [TestCase(id=f"TC-{i:03d}", title=title, type=typ, requirement_ids=rid_auth, steps=steps, expected=expected)
             for i, (title, typ, steps, expected) in enumerate([
                 ("Sign in with the emailed code", "e2e", ["Open the app", "Enter an email", "Send code", "Enter the 6-digit code"],
                  "The dashboard opens"),
                 ("APIs require sign-in", "api", ["Call a module endpoint without a token"], "401 Sign in required"),
                 ("Wrong codes are limited", "api", ["Request a code", "Enter 5 wrong codes", "Enter the right code"],
                  "Each wrong code is rejected; after 5 the code no longer works"),
                 ("Resend waits 30 seconds", "api", ["Request a code", "Request another immediately"], "429 Please wait"),
                 ("Sign out ends the session", "api", ["Sign in", "Sign out", "Call /api/auth/me"], "401"),
             ], start=1)]
    n = len(cases) + 1
    fr_for = {}
    for e in arch.entities:
        label = e.description.removeprefix("A record in ").rstrip(".").lower()
        match = next((r for r in srs_out.functional_requirements if label and label in r.title.lower()), None)
        if match:
            fr_for[e.name] = match.id
    for e in arch.entities:
        rid = [fr_for[e.name]] if e.name in fr_for else []
        for title, typ, steps, expected in [
            (f"Create {e.name} via API", "api", [f"POST /api/{e.table} with valid data"], "201 with the created record"),
            (f"Reject invalid {e.name}", "api", [f"POST /api/{e.table} without required fields"], "422 validation error"),
            (f"Update and delete {e.name}", "api", ["PUT the record", "DELETE the record", "GET it again"], "Updated, then 404 after delete"),
            (f"Create {e.name} in the UI", "e2e", ["Open the app", f"Navigate to {_title(e.table)}", "Fill the form", "Save"],
             "The new record is visible in the list"),
        ]:
            cases.append(TestCase(id=f"TC-{n:03d}", title=title, type=typ, requirement_ids=rid, steps=steps, expected=expected))
            n += 1
    mobile = any(p.lower() in ("android", "ios", "mobile", "tablet") for p in _platforms(project))
    if mobile:
        cases.append(TestCase(id=f"TC-{n:03d}", title="Smoke test on a phone-sized viewport", type="mobile", requirement_ids=["NFR-003"],
                              steps=["Open the app at 390x844", "Navigate to each module"], expected="No horizontal scrolling; all actions reachable"))
    return TestPlanOutput(summary=f"{len(cases)} test cases traced to the requirements.",
                          strategy=["API tests with pytest + FastAPI TestClient (run in the sandbox).",
                                    "Browser end-to-end tests with Playwright + TypeScript.",
                                    "Frontend type-check and production build.",
                                    "Mobile: responsive viewport tests now; Appium suite once native apps exist."],
                          test_cases=cases)


# ---------------------------------------------------------------- helpers
def _c(type_, title="", text="", items=None, columns=None, rows=None, fields=None, target="", image=""):
    return PComponent(type=type_, title=title, text=text, items=items or [], columns=columns or [], rows=rows or [],
                      fields=fields or [], target=target, image=image)


def _title(table: str) -> str:
    return table.replace("_", " ").title()


def _words(entity: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", " ", entity).lower()


def _kind(f: EntityField) -> str:
    return {"integer": "number", "number": "number", "date": "date", "datetime": "date", "text": "textarea",
            "boolean": "checkbox"}.get(f.type, "select" if f.name == "status" else "email" if "email" in f.name else "text")


def _sample(f: EntityField, i: int) -> str:
    if f.name == "status":
        return ["Open", "In progress", "Done"][i % 3]
    return {"integer": str(5 + i), "number": f"{120 + i * 35}.00", "date": f"2026-12-0{i + 1}",
            "datetime": f"2026-12-0{i + 1} 10:00", "boolean": "Yes"}.get(
        f.type, f"{f.name.replace('_', ' ').capitalize()} {i + 1}" if "email" not in f.name else f"user{i + 1}@company.com")


def _platforms(project) -> list[str]:
    import json
    try:
        p = project.platforms
        return list(p) if isinstance(p, (list, tuple)) else json.loads(p)
    except Exception:  # noqa: BLE001
        return []
