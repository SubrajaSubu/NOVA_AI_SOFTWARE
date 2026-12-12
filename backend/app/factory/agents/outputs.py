"""Structured output contracts for every agent. All fields are required so they map 1:1 to strict JSON schemas."""
from typing import Literal

from pydantic import BaseModel, ConfigDict


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------- Business Analyst ----------
class Actor(Strict):
    name: str
    description: str


class Module(Strict):
    name: str
    description: str


class Requirement(Strict):
    id: str
    title: str
    description: str
    priority: Literal["Must", "Should", "Could"]
    acceptance_criteria: list[str]


class UserStory(Strict):
    id: str
    role: str
    goal: str
    benefit: str
    requirement_ids: list[str]


class SRSOutput(Strict):
    summary: str
    actors: list[Actor]
    modules: list[Module]
    functional_requirements: list[Requirement]
    non_functional_requirements: list[Requirement]
    user_stories: list[UserStory]
    assumptions: list[str]
    open_questions: list[str]


# ---------- Solution Architect ----------
FieldType = Literal["string", "text", "integer", "number", "boolean", "date", "datetime"]


class EntityField(Strict):
    name: str  # snake_case
    type: FieldType
    required: bool
    description: str


class Entity(Strict):
    name: str   # PascalCase singular, e.g. LeaveRequest
    table: str  # snake_case plural, e.g. leave_requests
    description: str
    fields: list[EntityField]


class Endpoint(Strict):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str
    summary: str
    entity: str


class StackChoice(Strict):
    layer: str
    technology: str
    rationale: str


class Component(Strict):
    name: str
    responsibility: str


class Integration(Strict):
    name: str
    approach: str
    mocked: bool


class ArchitectureOutput(Strict):
    overview: str
    stack: list[StackChoice]
    components: list[Component]
    entities: list[Entity]
    endpoints: list[Endpoint]
    integrations: list[Integration]
    non_functional: list[str]
    risks: list[str]
    trade_offs: list[str]


# ---------- UI/UX ----------
class DesignTokens(Strict):
    primary: str
    secondary: str
    background: str
    surface: str
    text: str
    muted: str
    danger: str
    success: str
    font_family: str
    radius_px: int
    spacing_px: int
    gradient: str = ""          # CSS gradient for hero areas, e.g. "linear-gradient(135deg,#6366f1,#ec4899)"
    dark_mode: bool = False


class ScreenSpec(Strict):
    id: str
    name: str
    purpose: str
    platform_notes: str
    key_elements: list[str]


class UserFlow(Strict):
    name: str
    steps: list[str]


class Animation(Strict):
    name: str
    element: str
    trigger: str
    description: str


class Motion(Strict):
    level: Literal["none", "subtle", "rich"]
    duration_ms: int
    easing: str
    principles: list[str]


class UIDesignOutput(Strict):
    design_tokens: DesignTokens
    screens: list[ScreenSpec]
    user_flows: list[UserFlow]
    accessibility: list[str]
    responsive_rules: list[str]
    visual_style: str = ""
    motion: Motion = Motion(level="subtle", duration_ms=250, easing="ease-out", principles=[])
    animations: list[Animation] = []
    imagery: list[str] = []


# ---------- Prototype ----------
class PItem(Strict):
    label: str
    value: str
    target: str  # screen id to navigate to, or ""
    image: str = ""  # short photo subject, e.g. "doctor smiling", or ""
    icon: str = ""   # one emoji, or ""


class PField(Strict):
    label: str
    kind: Literal["text", "email", "number", "date", "select", "textarea", "password", "checkbox"]
    placeholder: str
    options: list[str]


class PComponent(Strict):
    type: Literal["header", "hero", "text", "stats", "table", "list", "form", "buttons", "card", "chart", "image", "gallery", "otp"]
    title: str
    text: str
    items: list[PItem]
    columns: list[str]
    rows: list[list[str]]
    fields: list[PField]
    target: str  # navigation target for form submit / table row / card click / otp verify, or ""
    image: str = ""  # photo subject for hero / card / image components, or ""


class PScreen(Strict):
    id: str
    title: str
    description: str
    components: list[PComponent]


class PNav(Strict):
    label: str
    target: str


class PTheme(Strict):
    primary: str
    background: str
    surface: str
    text: str
    muted: str
    radius: int
    gradient: str = ""
    font_family: str = ""
    dark: bool = False
    style: str = ""                                            # e.g. glassmorphism, minimal, playful
    motion: Literal["none", "subtle", "rich"] = "subtle"


class PrototypeOutput(Strict):
    app_name: str
    theme: PTheme
    navigation: list[PNav]
    start_screen: str
    screens: list[PScreen]


# ---------- Code ----------
class GeneratedFile(Strict):
    path: str      # relative POSIX path inside the project workspace
    content: str


class CodeOutput(Strict):
    summary: str
    files: list[GeneratedFile]
    notes: list[str]


class Finding(Strict):
    severity: Literal["critical", "high", "medium", "low"]
    file: str
    title: str
    detail: str
    recommendation: str


class ReviewOutput(Strict):
    summary: str
    findings: list[Finding]
    files: list[GeneratedFile]  # full replacement contents for files the reviewer fixed
    approved_for_qa: bool


# ---------- QA ----------
class TestCase(Strict):
    id: str
    title: str
    type: Literal["unit", "api", "ui", "e2e", "mobile"]
    requirement_ids: list[str]
    steps: list[str]
    expected: str


class TestPlanOutput(Strict):
    summary: str
    strategy: list[str]
    test_cases: list[TestCase]


class FixOutput(Strict):
    analysis: str
    files: list[GeneratedFile]


# ---------- Release ----------
class ReleaseOutput(Strict):
    summary: str
    files: list[GeneratedFile]
    release_notes: list[str]
    deployment_steps: list[str]
    known_issues: list[str]


# ---------- Project management ----------
class Milestone(Strict):
    name: str
    agents: list[str]
    deliverables: list[str]
    gate: str  # approval gate that closes the milestone, or ""


class ProjectPlanOutput(Strict):
    summary: str
    business_objectives: list[str]   # BRD: why the business wants this
    scope_in: list[str]
    scope_out: list[str]
    stakeholders: list[str]
    success_metrics: list[str]
    milestones: list[Milestone]
    risks: list[str]


# ---------- Database architecture ----------
class DBColumn(Strict):
    name: str
    type: str          # SQL type, e.g. VARCHAR(200), INTEGER, TIMESTAMPTZ
    constraints: str   # e.g. "PRIMARY KEY", "NOT NULL", "REFERENCES users(id)", or ""


class DBTable(Strict):
    name: str
    purpose: str
    columns: list[DBColumn]
    indexes: list[str]


class DatabaseDesignOutput(Strict):
    summary: str
    engine: str
    tables: list[DBTable]
    relationships: list[str]
    data_retention: list[str]
    migration_strategy: list[str]
