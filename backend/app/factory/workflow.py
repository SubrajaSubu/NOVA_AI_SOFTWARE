"""Project lifecycle, job kinds and the nine approval gates.

REQUIREMENTS -(analysis job)-> REQUIREMENTS_REVIEW
  --[REQUIREMENTS gate]--> ARCHITECTURE job -> ARCHITECTURE_REVIEW
  --[ARCHITECTURE gate]--> PROTOTYPE job -> PROTOTYPE_REVIEW
  --[PROTOTYPE gate]--> DEVELOPMENT_APPROVAL
  --[GENERATE_PRODUCTION_CODE gate]--> DEVELOPMENT job -> QA_READY
  --[INSTALL_DEPENDENCIES + RUN_TESTS gates]--> QA_EXECUTION job -> QA_DONE | BUG_FIX_REVIEW
        BUG_FIX_REVIEW --[BUG_FIX gate]--> APPLY_FIX job -> QA_READY (new source hash: tests need new approvals)
  QA_DONE -(delivery job)-> DELIVERY_REVIEW --[DELIVERY gate]--> RELEASE --[DEPLOY gate]--> DEPLOY_AUTHORIZED

Every gate decision is bound to the exact artifact version and SHA-256 that was reviewed. When the artifact
changes, its hash changes and the old approval no longer counts. The server re-checks gates when a job starts.
"""
from enum import StrEnum


class Stage(StrEnum):
    REQUIREMENTS = "REQUIREMENTS"
    ANALYSIS = "ANALYSIS"
    REQUIREMENTS_REVIEW = "REQUIREMENTS_REVIEW"
    ARCHITECTURE = "ARCHITECTURE"
    ARCHITECTURE_REVIEW = "ARCHITECTURE_REVIEW"
    PROTOTYPE = "PROTOTYPE"
    PROTOTYPE_REVIEW = "PROTOTYPE_REVIEW"
    DEVELOPMENT_APPROVAL = "DEVELOPMENT_APPROVAL"
    DEVELOPMENT = "DEVELOPMENT"
    QA_READY = "QA_READY"
    QA_EXECUTION = "QA_EXECUTION"
    BUG_FIX_REVIEW = "BUG_FIX_REVIEW"
    FIXING = "FIXING"
    QA_DONE = "QA_DONE"
    DELIVERY_PREP = "DELIVERY_PREP"
    DELIVERY_REVIEW = "DELIVERY_REVIEW"
    RELEASE = "RELEASE"
    DEPLOY_AUTHORIZED = "DEPLOY_AUTHORIZED"


class JobKind(StrEnum):
    ANALYSIS = "ANALYSIS"                      # Project Manager + Business Analyst
    ARCHITECTURE = "ARCHITECTURE"              # Solution Architect + Database Architect + UI/UX Designer
    PROTOTYPE = "PROTOTYPE"                    # Prototype Generator
    PROTOTYPE_REVISION = "PROTOTYPE_REVISION"
    DEVELOPMENT = "DEVELOPMENT"                # developers, reviewers, QA, automation, documentation
    QA_EXECUTION = "QA_EXECUTION"              # fixed QA steps in the sandbox + Debugging Agent proposal
    APPLY_FIX = "APPLY_FIX"                    # apply an approved bug-fix proposal
    DELIVERY = "DELIVERY"                      # Release Manager + Documentation + ZIP package


class ArtifactKind(StrEnum):
    PROJECT_PLAN = "PROJECT_PLAN"
    SRS = "SRS"
    ARCHITECTURE = "ARCHITECTURE"
    DB_DESIGN = "DB_DESIGN"
    UI_DESIGN = "UI_DESIGN"
    PROTOTYPE = "PROTOTYPE"
    SOURCE_MANIFEST = "SOURCE_MANIFEST"
    CODE_REVIEW = "CODE_REVIEW"
    SECURITY_REVIEW = "SECURITY_REVIEW"
    TEST_PLAN = "TEST_PLAN"
    TEST_REPORT = "TEST_REPORT"
    BUG_FIX_PROPOSAL = "BUG_FIX_PROPOSAL"
    DELIVERY_REPORT = "DELIVERY_REPORT"


class Gate(StrEnum):
    REQUIREMENTS = "REQUIREMENTS"
    ARCHITECTURE = "ARCHITECTURE"
    PROTOTYPE = "PROTOTYPE"
    GENERATE_PRODUCTION_CODE = "GENERATE_PRODUCTION_CODE"
    INSTALL_DEPENDENCIES = "INSTALL_DEPENDENCIES"
    RUN_TESTS = "RUN_TESTS"
    BUG_FIX = "BUG_FIX"
    DELIVERY = "DELIVERY"
    DEPLOY = "DEPLOY"


# Which artifact each gate is bound to. ARCHITECTURE binds to a bundle hash over ARCHITECTURE + DB_DESIGN + UI_DESIGN.
GATE_ARTIFACT: dict[str, str] = {
    Gate.REQUIREMENTS: ArtifactKind.SRS,
    Gate.ARCHITECTURE: "ARCHITECTURE_BUNDLE",
    Gate.PROTOTYPE: ArtifactKind.PROTOTYPE,
    Gate.GENERATE_PRODUCTION_CODE: ArtifactKind.PROTOTYPE,
    Gate.INSTALL_DEPENDENCIES: ArtifactKind.SOURCE_MANIFEST,
    Gate.RUN_TESTS: ArtifactKind.SOURCE_MANIFEST,
    Gate.BUG_FIX: ArtifactKind.BUG_FIX_PROPOSAL,
    Gate.DELIVERY: ArtifactKind.DELIVERY_REPORT,
    Gate.DEPLOY: ArtifactKind.DELIVERY_REPORT,
}
ARCHITECTURE_BUNDLE = (ArtifactKind.ARCHITECTURE, ArtifactKind.DB_DESIGN, ArtifactKind.UI_DESIGN)

# The stage a project must be in for a decision on each gate.
GATE_STAGES: dict[str, set[str]] = {
    Gate.REQUIREMENTS: {Stage.REQUIREMENTS_REVIEW},
    Gate.ARCHITECTURE: {Stage.ARCHITECTURE_REVIEW},
    Gate.PROTOTYPE: {Stage.PROTOTYPE_REVIEW},
    Gate.GENERATE_PRODUCTION_CODE: {Stage.DEVELOPMENT_APPROVAL},
    Gate.INSTALL_DEPENDENCIES: {Stage.QA_READY, Stage.QA_DONE},
    Gate.RUN_TESTS: {Stage.QA_READY, Stage.QA_DONE},
    Gate.BUG_FIX: {Stage.BUG_FIX_REVIEW},
    Gate.DELIVERY: {Stage.DELIVERY_REVIEW},
    Gate.DEPLOY: {Stage.RELEASE},
}
# Gates that authorise an action: only APPROVE makes sense (there is nothing to "request changes" on).
ACTION_GATES = {Gate.GENERATE_PRODUCTION_CODE, Gate.INSTALL_DEPENDENCIES, Gate.RUN_TESTS, Gate.DEPLOY}

GATE_LABELS = {
    Gate.REQUIREMENTS: "Requirements approval",
    Gate.ARCHITECTURE: "Architecture approval",
    Gate.PROTOTYPE: "Prototype approval",
    Gate.GENERATE_PRODUCTION_CODE: "Production code authorization",
    Gate.INSTALL_DEPENDENCIES: "Dependency installation approval",
    Gate.RUN_TESTS: "Test execution approval",
    Gate.BUG_FIX: "Bug fix approval",
    Gate.DELIVERY: "Delivery approval",
    Gate.DEPLOY: "Deployment authorization",
}

APPROVER_ROLES = ("owner", "admin")
EDITOR_ROLES = ("owner", "admin", "member")

# Requirements and the brief can change until production coding starts.
EDITABLE_STAGES = {Stage.REQUIREMENTS, Stage.REQUIREMENTS_REVIEW, Stage.ARCHITECTURE_REVIEW,
                   Stage.PROTOTYPE_REVIEW, Stage.DEVELOPMENT_APPROVAL}

# Stage to return to when a job fails, so it can be retried.
FAILURE_STAGE = {
    JobKind.ANALYSIS: Stage.REQUIREMENTS,
    JobKind.ARCHITECTURE: Stage.REQUIREMENTS_REVIEW,
    JobKind.PROTOTYPE: Stage.ARCHITECTURE_REVIEW,
    JobKind.PROTOTYPE_REVISION: Stage.PROTOTYPE_REVIEW,
    JobKind.DEVELOPMENT: Stage.DEVELOPMENT_APPROVAL,
    JobKind.QA_EXECUTION: Stage.QA_READY,
    JobKind.APPLY_FIX: Stage.BUG_FIX_REVIEW,
    JobKind.DELIVERY: Stage.QA_DONE,
}

PHASES = [
    ("Requirements", [Stage.REQUIREMENTS, Stage.ANALYSIS, Stage.REQUIREMENTS_REVIEW]),
    ("Architecture & UI/UX", [Stage.ARCHITECTURE, Stage.ARCHITECTURE_REVIEW]),
    ("Prototype", [Stage.PROTOTYPE, Stage.PROTOTYPE_REVIEW]),
    ("Development", [Stage.DEVELOPMENT_APPROVAL, Stage.DEVELOPMENT]),
    ("QA & testing", [Stage.QA_READY, Stage.QA_EXECUTION, Stage.BUG_FIX_REVIEW, Stage.FIXING, Stage.QA_DONE]),
    ("Delivery", [Stage.DELIVERY_PREP, Stage.DELIVERY_REVIEW]),
    ("Deployment", [Stage.RELEASE, Stage.DEPLOY_AUTHORIZED]),
]

AGENTS = [
    ("Project Manager", "Plans milestones, scope and the business case (BRD)."),
    ("Business Analyst", "Writes the SRS: requirements, user stories, acceptance criteria."),
    ("Solution Architect", "Chooses the stack, components, data model and API contract."),
    ("Database Architect", "Designs tables, keys, indexes, retention and migrations."),
    ("UI/UX Designer", "Design tokens, screens, flows, motion and accessibility."),
    ("Prototype Generator", "Builds the clickable mock-data prototype."),
    ("Database Developer", "Writes the schema and ordered migrations."),
    ("Backend Developer", "Implements the API with sign-in and tests."),
    ("Integration Developer", "Isolates ERP/third-party systems behind mocked adapters."),
    ("Frontend Developer", "Implements the web client matching the approved prototype."),
    ("Code Reviewer", "Reviews correctness, maintainability and test coverage."),
    ("Security Reviewer", "Reviews secrets, injection, auth and unsafe patterns (read-only)."),
    ("QA Engineer", "Derives a traceable test plan from acceptance criteria."),
    ("Playwright Automation Engineer", "Writes Playwright TypeScript and pytest suites."),
    ("Debugging Agent", "Analyses failures and proposes fixes (applied only after approval)."),
    ("Documentation Agent", "Writes the user guide, API and architecture docs."),
    ("Release Manager", "Prepares the delivery package and deployment configuration."),
]

PLATFORMS = ["Web", "Android", "iOS", "Tablet", "Desktop"]
STYLES = ["Modern gradient", "Glassmorphism", "Minimal", "Playful", "Corporate", "Dark neon"]
