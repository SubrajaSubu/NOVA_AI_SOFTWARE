"""LangGraph orchestration of the NOVA AI agent team.

Each job kind is a small state graph. Nodes call agents, persist versioned artifacts, write validated files to
the project workspace and advance the project stage. Human approval gates sit *between* graphs, and every graph
re-checks the gates it depends on before doing anything (defence in depth: the API checks them too).
"""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from app.ai.providers import get_provider
from app.core.config import get_settings
from app.factory import agents, services, workspace
from app.factory.agents import RunContext
from app.factory.agents.codegen import has_erp
from app.factory.executor import get_executor, qa_steps
from app.factory.workflow import ArtifactKind, Gate, Stage


class GateError(PermissionError):
    pass


class FactoryState(TypedDict, total=False):
    srs: Any
    arch: Any
    ui: Any
    proto: Any
    feedback: str
    review_ok: bool
    review_text: str
    iteration: int
    iterations: list
    last_failures: str
    outcome: str
    reason: str


def require_gates(rc: RunContext, *gates: str) -> None:
    rows = services.approvals(rc.db, rc.project.id)
    missing = [g for g in gates if not services.gate_approved(rc.db, rc.project.id, g, rows)]
    if missing:
        raise GateError(f"Blocked: approval missing or out of date for {', '.join(missing)}.")


def _stage(rc: RunContext, stage: str) -> None:
    rc.project.status = stage
    rc.db.commit()
    services.audit(rc.db, rc.project, "stage", details={"stage": str(stage), "correlation_id": rc.correlation_id})


def _save(rc: RunContext, kind: str, data):
    return services.save_artifact(rc.db, rc.project, kind, data, rc.correlation_id)


def _load_design(rc: RunContext) -> FactoryState:
    pid = rc.project.id
    return {"srs": services.load(services.latest(rc.db, pid, ArtifactKind.SRS)),
            "arch": services.load(services.latest(rc.db, pid, ArtifactKind.ARCHITECTURE)),
            "ui": services.load(services.latest(rc.db, pid, ArtifactKind.UI_DESIGN)),
            "proto": services.load(services.latest(rc.db, pid, ArtifactKind.PROTOTYPE))}


def _write(rc: RunContext, out, label: str, forbid: set[str] = frozenset()) -> list[str]:
    files = workspace.write_files(rc.project.id, out.files, forbid=forbid)
    if files:
        workspace.git_commit(rc.project.id, f"{label}: {getattr(out, 'summary', '') or getattr(out, 'analysis', '')}"[:200])
    services.audit(rc.db, rc.project, "files.written",
                   details={"agent": label, "count": len(files), "correlation_id": rc.correlation_id})
    return files


def _linear(nodes: list[tuple[str, Any]], state: dict) -> None:
    g = StateGraph(FactoryState)
    for name, fn in nodes:
        g.add_node(name, fn)
    g.add_edge(START, nodes[0][0])
    for (a, _), (b, _) in zip(nodes, nodes[1:]):
        g.add_edge(a, b)
    g.add_edge(nodes[-1][0], END)
    g.compile().invoke(state)


# =========================================================================== requirements
def run_analysis(rc: RunContext, feedback: str = "") -> None:
    previous = services.load(services.latest(rc.db, rc.project.id, ArtifactKind.SRS))

    def manager(state):
        _stage(rc, Stage.ANALYSIS)
        _save(rc, ArtifactKind.PROJECT_PLAN, agents.project_manager(rc, state.get("feedback", "")))
        return {}

    def analyst(state):
        srs = agents.business_analyst(rc, previous if state.get("feedback") else None, state.get("feedback", ""))
        _save(rc, ArtifactKind.SRS, srs)
        _stage(rc, Stage.REQUIREMENTS_REVIEW)
        return {"srs": srs}

    _linear([("project_manager", manager), ("business_analyst", analyst)], {"feedback": feedback})


# =========================================================================== architecture & UI/UX
def run_architecture(rc: RunContext, feedback: str = "") -> None:
    require_gates(rc, Gate.REQUIREMENTS)

    def architect(state):
        _stage(rc, Stage.ARCHITECTURE)
        arch = agents.solution_architect(rc, state["srs"], state.get("feedback", ""))
        _save(rc, ArtifactKind.ARCHITECTURE, arch)
        return {"arch": arch}

    def db_architect(state):
        _save(rc, ArtifactKind.DB_DESIGN, agents.database_architect(rc, state["srs"], state["arch"]))
        return {}

    def designer(state):
        ui = agents.uiux_designer(rc, state["srs"], state["arch"])
        _save(rc, ArtifactKind.UI_DESIGN, ui)
        _stage(rc, Stage.ARCHITECTURE_REVIEW)
        return {"ui": ui}

    _linear([("solution_architect", architect), ("database_architect", db_architect), ("uiux_designer", designer)],
            {**_load_design(rc), "feedback": feedback})


# =========================================================================== prototype
def _check_prototype(proto) -> None:
    ids = {s.id for s in proto.screens}
    if proto.start_screen not in ids:
        proto.start_screen = proto.screens[0].id if proto.screens else ""
    for s in proto.screens:
        for c in s.components:
            if c.target and c.target not in ids:
                c.target = ""
            for it in c.items:
                if it.target and it.target not in ids:
                    it.target = ""
    proto.navigation = [n for n in proto.navigation if n.target in ids]


def run_prototype(rc: RunContext, feedback: str = "") -> None:
    require_gates(rc, Gate.REQUIREMENTS, Gate.ARCHITECTURE)

    def build(state):
        _stage(rc, Stage.PROTOTYPE)
        proto = agents.prototype_builder(rc, state["srs"], state["arch"], state["ui"],
                                         state.get("proto") if state.get("feedback") else None, state.get("feedback", ""))
        _check_prototype(proto)
        _save(rc, ArtifactKind.PROTOTYPE, proto)
        _stage(rc, Stage.PROTOTYPE_REVIEW)
        return {"proto": proto}

    _linear([("prototype_generator", build)], {**_load_design(rc), "feedback": feedback})


# =========================================================================== development
def _bugs_from_review(rc: RunContext, review, source: str) -> None:
    for f in review.findings:
        if f.severity in ("critical", "high"):
            services.add_bug(rc.db, rc.project, source, f.severity, f.title, f"{f.detail}\n\nRecommendation: {f.recommendation}", f.file)
    rc.db.commit()


def run_development(rc: RunContext) -> None:
    require_gates(rc, Gate.REQUIREMENTS, Gate.ARCHITECTURE, Gate.PROTOTYPE, Gate.GENERATE_PRODUCTION_CODE)
    pid = rc.project.id

    def database(state):
        _stage(rc, Stage.DEVELOPMENT)
        _write(rc, agents.database_engineer(rc, state["srs"], state["arch"]), "Database Developer")
        return {}

    def backend(state):
        _write(rc, agents.backend_developer(rc, state["srs"], state["arch"], workspace.read_files(pid)), "Backend Developer")
        return {}

    def integration(state):
        _write(rc, agents.integration_engineer(rc, state["arch"], workspace.read_files(pid)), "Integration Developer")
        return {}

    def frontend(state):
        out = agents.frontend_developer(rc, state["srs"], state["arch"], state["ui"], state["proto"], workspace.read_files(pid))
        _write(rc, out, "Frontend Developer")
        return {}

    def review(state):
        out = agents.code_reviewer(rc, state["srs"], state["arch"], workspace.read_files(pid))
        _save(rc, ArtifactKind.CODE_REVIEW, out)
        if out.files:
            _write(rc, out, "Code Reviewer fixes", forbid=workspace.DEPENDENCY_MANIFESTS)
        _bugs_from_review(rc, out, "CODE_REVIEW")
        blocking = [f for f in out.findings if f.severity == "critical"]
        text = "\n".join(f"[{f.severity}] {f.file}: {f.title} – {f.detail} → {f.recommendation}" for f in blocking)
        return {"review_ok": out.approved_for_qa and not blocking, "review_text": text}

    def review_fix(state):
        fix = agents.bug_fixer(rc, state["arch"], workspace.read_files(pid), "Code review blocking findings:\n" + state["review_text"])
        _write(rc, fix, "Debugging Agent (review findings)", forbid=workspace.DEPENDENCY_MANIFESTS)
        return {}

    def security(state):
        out = agents.security_reviewer(rc, workspace.read_files(pid))
        _save(rc, ArtifactKind.SECURITY_REVIEW, out)
        _bugs_from_review(rc, out, "SECURITY_REVIEW")
        return {}

    def qa_plan(state):
        plan = agents.qa_planner(rc, state["srs"], state["arch"], state["ui"])
        _save(rc, ArtifactKind.TEST_PLAN, plan)
        tests = agents.automation_engineer(rc, plan, state["arch"], workspace.read_files(pid))
        _write(rc, tests, "Playwright Automation Engineer", forbid=workspace.DEPENDENCY_MANIFESTS)
        return {}

    def docs(state):
        _write(rc, agents.documentation_agent(rc, state["srs"], state["arch"], workspace.read_files(pid)),
               "Documentation Agent", forbid=workspace.DEPENDENCY_MANIFESTS)
        return {}

    def finalize(state):
        workspace.git_commit(pid, "Development complete")
        _save(rc, ArtifactKind.SOURCE_MANIFEST, workspace.manifest(pid))
        _stage(rc, Stage.QA_READY)
        return {}

    g = StateGraph(FactoryState)
    for name, fn in [("database_developer", database), ("backend_developer", backend),
                     ("integration_developer", integration), ("frontend_developer", frontend),
                     ("code_reviewer", review), ("review_fix", review_fix), ("security_reviewer", security),
                     ("qa_engineer", qa_plan), ("documentation_agent", docs), ("finalize", finalize)]:
        g.add_node(name, fn)
    g.add_edge(START, "database_developer")
    g.add_edge("database_developer", "backend_developer")
    g.add_conditional_edges("backend_developer", lambda s: "integration" if has_erp(rc.project) else "frontend",
                            {"integration": "integration_developer", "frontend": "frontend_developer"})
    g.add_edge("integration_developer", "frontend_developer")
    g.add_edge("frontend_developer", "code_reviewer")
    g.add_conditional_edges("code_reviewer", lambda s: "ok" if s.get("review_ok") else "fix",
                            {"ok": "security_reviewer", "fix": "review_fix"})
    g.add_edge("review_fix", "security_reviewer")
    g.add_edge("security_reviewer", "qa_engineer")
    g.add_edge("qa_engineer", "documentation_agent")
    g.add_edge("documentation_agent", "finalize")
    g.add_edge("finalize", END)
    g.compile().invoke(_load_design(rc))


# =========================================================================== QA execution
def _junit(path) -> list[dict]:
    if not path.is_file():
        return []
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError:
        return []
    suites = [root] if root.tag == "testsuite" else list(root.iter("testsuite"))
    return [{"suite": s.get("name", path.stem), "tests": int(s.get("tests", 0)), "failures": int(s.get("failures", 0)),
             "errors": int(s.get("errors", 0)), "skipped": int(s.get("skipped", 0))} for s in suites]


def run_qa(rc: RunContext) -> None:
    # Executing generated code: both approvals must be bound to the source version that is about to run.
    require_gates(rc, Gate.INSTALL_DEPENDENCIES, Gate.RUN_TESTS)
    pid = rc.project.id
    executor = get_executor()
    can_propose = not get_provider().offline
    settings = get_settings()

    def execute(state):
        _stage(rc, Stage.QA_EXECUTION)
        base = workspace.project_dir(pid)
        reports = base / "reports"
        reports.mkdir(exist_ok=True)
        for old in reports.glob("*-junit.xml"):
            old.unlink()
        ok, reason = executor.available()
        results, failed_groups = [], set()
        if not ok:
            services.audit(rc.db, rc.project, "execution.skipped", details={"reason": reason})
        for step in qa_steps(executor, workspace.read_files(pid)):
            if not ok or step.cwd in failed_groups:
                results.append({"name": step.name, "command": " ".join(step.command), "status": "skipped",
                                "exit_code": None, "duration_s": 0,
                                "output": reason if not ok else "skipped because an earlier step failed"})
                continue
            if rc.job:
                rc.job.progress = f"QA: {step.name}"
                rc.db.commit()
            r = executor.run(step, base, settings.factory_execution_timeout_seconds)
            results.append(r.__dict__)
            services.audit(rc.db, rc.project, "execution.step",
                           details={"step": r.name, "status": r.status, "duration_s": r.duration_s, "executor": executor.name})
            if r.status != "passed":
                failed_groups.add(step.cwd)
        junit = _junit(reports / "backend-junit.xml") + _junit(reports / "e2e-junit.xml")
        failures = "\n\n".join(f"### {r['name']} ({r['status']})\n{r['output']}" for r in results if r["status"] in ("failed", "error"))
        outcome = "NOT_EXECUTED" if not ok or not results else ("FAILED" if failures else "PASSED")
        return {"iterations": [{"iteration": 1, "steps": results, "junit": junit, "fix": ""}],
                "last_failures": failures, "outcome": outcome, "reason": reason}

    def report(state):
        its, outcome = state["iterations"], state["outcome"]
        last = its[-1]
        totals = {k: sum(j[k] for j in last["junit"]) for k in ("tests", "failures", "errors", "skipped")}
        if outcome == "NOT_EXECUTED":
            detail = last["steps"][0]["output"] if last["steps"] else "no runnable steps were generated"
            summary = f"Tests were generated but NOT executed: {detail}"
        else:
            summary = (f"{outcome} on the {executor.name} executor. "
                       f"Automated tests: {totals['tests']} run, {totals['failures']} failed, {totals['errors']} errors.")
        data = {"outcome": outcome, "summary": summary, "executor": executor.name, "totals": totals, "iterations": its,
                "source_sha256": services.latest(rc.db, pid, ArtifactKind.SOURCE_MANIFEST).sha256}
        art = _save(rc, ArtifactKind.TEST_REPORT, data)
        reports = workspace.project_dir(pid) / "reports"
        (reports / "test-report.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
        (reports / "test-report.md").write_text(services.render_markdown(ArtifactKind.TEST_REPORT, art.content), encoding="utf-8")
        for r in last["steps"]:
            if r["status"] in ("failed", "error"):
                services.add_bug(rc.db, rc.project, "QA", "high", f"QA step failed: {r['name']}", r["output"][-4000:])
        rc.db.commit()
        return {}

    def debugging(state):
        out = agents.bug_fixer(rc, _load_design(rc)["arch"], workspace.read_files(pid), state["last_failures"])
        out.files = [f for f in out.files if f.path.replace("\\", "/").strip() not in workspace.DEPENDENCY_MANIFESTS]
        workspace.validate_files(out.files)
        if out.files:
            # A proposal only. Nothing is written until an owner/admin approves the BUG_FIX gate for this exact hash.
            _save(rc, ArtifactKind.BUG_FIX_PROPOSAL, out)
            _stage(rc, Stage.BUG_FIX_REVIEW)
        else:
            services.audit(rc.db, rc.project, "debugging.no_fix", details={"analysis": out.analysis[:1000]})
            _stage(rc, Stage.QA_DONE)
        return {}

    def done(state):
        _stage(rc, Stage.QA_DONE)
        return {}

    g = StateGraph(FactoryState)
    g.add_node("execute_tests", execute)
    g.add_node("test_report", report)
    g.add_node("debugging_agent", debugging)
    g.add_node("qa_done", done)
    g.add_edge(START, "execute_tests")
    g.add_edge("execute_tests", "test_report")
    g.add_conditional_edges("test_report", lambda s: "debug" if s["outcome"] == "FAILED" and can_propose else "done",
                            {"debug": "debugging_agent", "done": "qa_done"})
    g.add_edge("debugging_agent", END)
    g.add_edge("qa_done", END)
    g.compile().invoke({})


def run_apply_fix(rc: RunContext) -> None:
    require_gates(rc, Gate.BUG_FIX)
    pid = rc.project.id
    proposal = services.load(services.latest(rc.db, pid, ArtifactKind.BUG_FIX_PROPOSAL))
    from app.factory.agents.outputs import FixOutput
    fix = FixOutput.model_validate(proposal)

    def apply(state):
        _stage(rc, Stage.FIXING)
        _write(rc, fix, "Approved bug fix", forbid=workspace.DEPENDENCY_MANIFESTS)
        workspace.git_commit(pid, "Approved bug fix applied")
        # New source hash: the earlier INSTALL_DEPENDENCIES / RUN_TESTS approvals no longer apply.
        _save(rc, ArtifactKind.SOURCE_MANIFEST, workspace.manifest(pid))
        _stage(rc, Stage.QA_READY)
        return {}

    _linear([("apply_fix", apply)], {})


# =========================================================================== delivery
def run_delivery(rc: RunContext) -> None:
    pid = rc.project.id
    report = services.latest(rc.db, pid, ArtifactKind.TEST_REPORT)
    if report is None:
        raise GateError("Run QA before preparing the delivery.")

    def release(state):
        _stage(rc, Stage.DELIVERY_PREP)
        arch = _load_design(rc)["arch"]
        report_data = json.loads(report.content)
        out = agents.release_manager(rc, arch, report_data["summary"], workspace.read_files(pid))
        _write(rc, out, "Release Manager", forbid=workspace.DEPENDENCY_MANIFESTS)
        commit = workspace.git_commit(pid, "Release candidate")
        prev = services.latest(rc.db, pid, ArtifactKind.DELIVERY_REPORT)
        version = 1 if prev is None else prev.version + 1
        known = list(out.known_issues)
        if report_data["outcome"] != "PASSED":
            known.insert(0, f"Automated tests did not pass in the factory: {report_data['outcome']}. {report_data['summary']}")
        data = {"version": version, "summary": out.summary, "test_outcome": report_data["outcome"], "commit": commit,
                "release_notes": out.release_notes, "deployment_steps": out.deployment_steps, "known_issues": known,
                "package": ""}
        md = services.render_markdown(ArtifactKind.DELIVERY_REPORT, json.dumps(data))
        path = workspace.package(pid, version, {"DELIVERY_REPORT.md": md})
        data["package"] = path.name
        _save(rc, ArtifactKind.DELIVERY_REPORT, data)
        _stage(rc, Stage.DELIVERY_REVIEW)
        return {}

    _linear([("release_manager", release)], {})
