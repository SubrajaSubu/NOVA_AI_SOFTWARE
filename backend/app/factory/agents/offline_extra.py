"""Offline (template) output for the agents NOVA AI adds to the starter team."""
from __future__ import annotations

import re

from .outputs import (
    ArchitectureOutput, CodeOutput, DatabaseDesignOutput, DBColumn, DBTable, Finding, GeneratedFile, Milestone,
    ProjectPlanOutput, ReviewOutput, SRSOutput,
)

SQL_TYPES = {"string": "VARCHAR(200)", "text": "TEXT", "integer": "INTEGER", "number": "NUMERIC(12,2)",
             "boolean": "BOOLEAN", "date": "DATE", "datetime": "TIMESTAMPTZ", "email": "VARCHAR(320)"}


def project_plan(project) -> ProjectPlanOutput:
    name = project.name
    return ProjectPlanOutput(
        summary=f"{name}: {project.description[:400] or 'a new application'}",
        business_objectives=[f"Give the team one place to run {name}.", "Replace spreadsheets and email hand-offs.",
                             "Make status visible to managers in real time."],
        scope_in=["Email one-time-code sign-in", "Core modules from the description", "Dashboard", "Responsive web client"],
        scope_out=["Payments", "Native app store releases", "Live third-party integrations (mocked until approved)"],
        stakeholders=["Project owner", "End users", "Administrators"],
        success_metrics=["Users complete the main task without training", "All acceptance criteria covered by tests",
                         "No critical security findings at delivery"],
        milestones=[
            Milestone(name="Requirements", agents=["Project Manager", "Business Analyst"], deliverables=["BRD", "SRS", "User stories"], gate="REQUIREMENTS"),
            Milestone(name="Architecture & UI/UX", agents=["Solution Architect", "Database Architect", "UI/UX Designer"], deliverables=["Architecture", "Database design", "UI/UX design"], gate="ARCHITECTURE"),
            Milestone(name="Prototype", agents=["Prototype Generator"], deliverables=["Clickable prototype"], gate="PROTOTYPE"),
            Milestone(name="Development", agents=["Database Developer", "Backend Developer", "Integration Developer", "Frontend Developer", "Code Reviewer", "Security Reviewer"], deliverables=["Source code", "Reviews"], gate="GENERATE_PRODUCTION_CODE"),
            Milestone(name="QA", agents=["QA Engineer", "Playwright Automation Engineer", "Debugging Agent"], deliverables=["Test plan", "Automated tests", "Test report"], gate="RUN_TESTS"),
            Milestone(name="Delivery", agents=["Documentation Agent", "Release Manager"], deliverables=["Docs", "ZIP package", "Deployment config"], gate="DELIVERY"),
        ],
        risks=["Requirements may change after the prototype review.", "Integration credentials may arrive late.",
               "Offline template mode produces generic code; connect an AI provider for tailored output."])


def database_design(arch: ArchitectureOutput) -> DatabaseDesignOutput:
    tables = [DBTable(name="users", purpose="Signed-in users (email one-time-code sign-in).", columns=[
        DBColumn(name="id", type="BIGSERIAL", constraints="PRIMARY KEY"),
        DBColumn(name="email", type="VARCHAR(320)", constraints="NOT NULL UNIQUE"),
        DBColumn(name="created_at", type="TIMESTAMPTZ", constraints="NOT NULL DEFAULT now()")], indexes=[])]
    for e in arch.entities:
        cols = [DBColumn(name="id", type="BIGSERIAL", constraints="PRIMARY KEY")]
        cols += [DBColumn(name=f.name, type=SQL_TYPES.get(f.type, "TEXT"), constraints="NOT NULL" if f.required else "")
                 for f in e.fields]
        cols += [DBColumn(name="created_at", type="TIMESTAMPTZ", constraints="NOT NULL DEFAULT now()"),
                 DBColumn(name="updated_at", type="TIMESTAMPTZ", constraints="NOT NULL DEFAULT now()")]
        idx = [f"CREATE INDEX ix_{e.table}_created_at ON {e.table} (created_at)"]
        if e.fields:
            idx.append(f"CREATE INDEX ix_{e.table}_{e.fields[0].name} ON {e.table} ({e.fields[0].name})")
        tables.append(DBTable(name=e.table, purpose=e.description, columns=cols, indexes=idx))
    return DatabaseDesignOutput(
        summary=f"{len(tables)} tables for PostgreSQL; SQLite is used for local development and tests.",
        engine="PostgreSQL 16", tables=tables,
        relationships=["Records are owned by the organization of the signed-in user (added with roles)."],
        data_retention=["Sign-in codes expire after 10 minutes and are deleted on use.", "Sessions expire after 12 hours."],
        migration_strategy=["Ordered, forward-only SQL migrations in database/migrations/.",
                            "Every migration is reviewed and applied in staging before production."])


_RISKY = [
    (r"sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{20,}|BEGIN (RSA |EC )?PRIVATE KEY|AKIA[0-9A-Z]{16}", "critical", "Possible secret in source",
     "A credential-like string was found.", "Remove it and load the value from the environment / a secret manager."),
    (r"\beval\(|\bexec\(", "high", "Dynamic code execution", "eval/exec runs arbitrary code.", "Remove eval/exec; parse data explicitly."),
    (r"shell\s*=\s*True|os\.system\(", "high", "Shell command execution", "Commands built at runtime can be injected.",
     "Use subprocess with an argument list and no shell."),
    (r"pickle\.loads?\(|yaml\.load\((?![^)]*SafeLoader)", "high", "Unsafe deserialization", "Untrusted data can execute code.",
     "Use json or yaml.safe_load."),
    (r"execute\(\s*f[\"']|execute\([^)]*%\s*\(|execute\([^)]*\+\s*\w", "high", "Possible SQL injection",
     "SQL appears to be built from strings.", "Use parameterized queries."),
    (r"allow_origins\s*=\s*\[\s*[\"']\*[\"']", "medium", "Wildcard CORS", "Any website can call the API.", "List the allowed origins."),
    (r"dangerouslySetInnerHTML|\.innerHTML\s*=", "medium", "Raw HTML injection", "Unescaped HTML enables XSS.", "Render text, or sanitize."),
]


def security_review(files: dict[str, str]) -> ReviewOutput:
    findings: list[Finding] = []
    for path, content in sorted(files.items()):
        if path.endswith((".md", ".lock")) or "/tests/" in path or path.startswith("frontend/e2e/"):
            continue
        for pattern, sev, title, detail, rec in _RISKY:
            if re.search(pattern, content):
                findings.append(Finding(severity=sev, file=path, title=title, detail=detail, recommendation=rec))
    if not any(p.endswith("app/auth.py") for p in files):
        findings.append(Finding(severity="high", file="backend/app", title="No authentication module",
                                detail="Endpoints may be reachable without signing in.", recommendation="Add sign-in before exposing the service."))
    critical = any(f.severity == "critical" for f in findings)
    return ReviewOutput(summary=f"Offline security scan (pattern based): {len(findings)} finding(s). Connect an AI provider for an in-depth review.",
                        findings=findings, files=[], approved_for_qa=not critical)


def documentation(project, srs: SRSOutput, arch: ArchitectureOutput) -> CodeOutput:
    guide = [f"# {project.name} — user guide", "", "## Signing in",
             "Enter your email, then the 6-digit code you receive. Codes expire after 10 minutes.", "", "## Modules"]
    guide += [f"### {m.name}\n{m.description}\n" for m in srs.modules]
    api = [f"# {project.name} — API", "", "All endpoints except `GET /api/health` and `/api/auth/*` need `Authorization: Bearer <token>`.", "",
           "| Method | Path | Summary |", "|---|---|---|"]
    api += [f"| {e.method} | `{e.path}` | {e.summary} |" for e in arch.endpoints]
    design = [f"# {project.name} — architecture", "", arch.overview, "", "## Stack"]
    design += [f"- **{s.layer}**: {s.technology} — {s.rationale}" for s in arch.stack]
    design += ["", "## Components"] + [f"- **{c.name}**: {c.responsibility}" for c in arch.components]
    design += ["", "## Data model"] + [f"- `{e.table}`: {e.description}" for e in arch.entities]
    return CodeOutput(summary="User guide, API reference and architecture notes.", notes=[], files=[
        GeneratedFile(path="docs/USER_GUIDE.md", content="\n".join(guide) + "\n"),
        GeneratedFile(path="docs/API.md", content="\n".join(api) + "\n"),
        GeneratedFile(path="docs/ARCHITECTURE.md", content="\n".join(design) + "\n")])
