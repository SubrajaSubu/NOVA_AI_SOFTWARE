"""Software Factory: offline end-to-end pipeline, gates bound to hashes, roles and tenant isolation."""
import uuid
import zipfile

from app.factory import workspace
from tests.factory.conftest import add_member, auth

BRIEF = {"name": "Leave Tracker", "description": "Employees request leave, managers approve leave requests.",
         "platforms": ["Web"]}


def create(c, h, **kw):
    r = c.post("/v1/factory/projects", json={**BRIEF, **kw}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def detail(c, pid, h):
    r = c.get(f"/v1/factory/projects/{pid}", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def gate(d, name):
    return next(g for g in d["gates"] if g["gate"] == name)


def decide(c, pid, h, name, decision="APPROVE", comment="", sha=None):
    d = detail(c, pid, h)
    sha = sha or gate(d, name)["subject"]["sha256"]
    return c.post(f"/v1/factory/projects/{pid}/decisions", headers=h,
                  json={"gate": name, "decision": decision, "artifact_sha256": sha, "comment": comment})


def to_stage(c, pid, h, stop):
    for g in ["REQUIREMENTS", "ARCHITECTURE", "PROTOTYPE", "GENERATE_PRODUCTION_CODE"]:
        if g == stop:
            return
        r = decide(c, pid, h, g)
        assert r.status_code == 200, (g, r.text)


def test_context_creates_personal_org_and_reports_offline_mode(fx, owner):
    r = fx.get("/v1/factory/context", headers=owner["h"])
    assert r.status_code == 200
    body = r.json()
    assert body["orgs"][0]["role"] == "owner"
    assert body["system"]["provider"] == "offline" and body["system"]["offline"] is True
    assert len(body["agents"]) == 17 and len(body["gates"]) == 9
    assert "key" not in str(body["system"]).lower() or "api_key" not in str(body)


def test_requires_auth(fx):
    assert fx.get("/v1/factory/projects").status_code == 401
    assert fx.get("/v1/factory/projects", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_full_pipeline_offline(fx, owner):
    h = owner["h"]
    p = create(fx, h)
    pid = p["id"]
    d = detail(fx, pid, h)
    assert d["status"] == "REQUIREMENTS_REVIEW"
    assert {"PROJECT_PLAN", "SRS"} <= set(d["artifacts"])
    assert d["pending_gates"] == ["REQUIREMENTS"]

    # No code before authorization: development/tests/delivery endpoints are refused.
    assert fx.post(f"/v1/factory/projects/{pid}/development", headers=h).status_code == 409
    assert fx.post(f"/v1/factory/projects/{pid}/run-tests", headers=h).status_code == 409

    assert decide(fx, pid, h, "REQUIREMENTS").status_code == 200
    d = detail(fx, pid, h)
    assert d["status"] == "ARCHITECTURE_REVIEW" and {"ARCHITECTURE", "DB_DESIGN", "UI_DESIGN"} <= set(d["artifacts"])
    assert decide(fx, pid, h, "ARCHITECTURE").status_code == 200
    assert detail(fx, pid, h)["status"] == "PROTOTYPE_REVIEW"
    assert workspace.read_files(uuid.UUID(pid)) == {}  # still no code
    assert decide(fx, pid, h, "PROTOTYPE").status_code == 200
    assert detail(fx, pid, h)["status"] == "DEVELOPMENT_APPROVAL"
    assert decide(fx, pid, h, "GENERATE_PRODUCTION_CODE").status_code == 200

    d = detail(fx, pid, h)
    assert d["status"] == "QA_READY", d["job"]
    files = workspace.read_files(uuid.UUID(pid))
    assert "backend/app/main.py" in files and "frontend/package.json" in files
    assert any(f.startswith("frontend/e2e/") for f in files) and "docs/API.md" in files
    assert {"CODE_REVIEW", "SECURITY_REVIEW", "TEST_PLAN", "SOURCE_MANIFEST"} <= set(d["artifacts"])

    # Running tests needs BOTH approvals for this exact source version.
    assert fx.post(f"/v1/factory/projects/{pid}/run-tests", headers=h).status_code == 403
    assert decide(fx, pid, h, "INSTALL_DEPENDENCIES").status_code == 200
    assert fx.post(f"/v1/factory/projects/{pid}/run-tests", headers=h).status_code == 403
    assert decide(fx, pid, h, "RUN_TESTS").status_code == 200
    assert fx.post(f"/v1/factory/projects/{pid}/run-tests", headers=h).status_code == 200
    d = detail(fx, pid, h)
    assert d["status"] == "QA_DONE"
    report = fx.get(f"/v1/factory/projects/{pid}/artifacts/{d['artifacts']['TEST_REPORT']['id']}", headers=h).json()
    assert report["data"]["outcome"] == "NOT_EXECUTED"  # execution disabled: never claimed as passed

    assert fx.post(f"/v1/factory/projects/{pid}/delivery", headers=h).status_code == 200
    assert detail(fx, pid, h)["status"] == "DELIVERY_REVIEW"
    assert decide(fx, pid, h, "DEPLOY").status_code == 409  # deploy only after delivery approval
    assert decide(fx, pid, h, "DELIVERY").status_code == 200
    r = decide(fx, pid, h, "DEPLOY")
    assert r.status_code == 200 and "never deploys" in r.json()["message"]
    assert detail(fx, pid, h)["status"] == "DEPLOY_AUTHORIZED"

    z = fx.get(f"/v1/factory/projects/{pid}/delivery/download", headers=h)
    assert z.status_code == 200 and z.headers["content-type"] == "application/zip"
    import io
    names = zipfile.ZipFile(io.BytesIO(z.content)).namelist()
    assert "DELIVERY_REPORT.md" in names and "source/backend/app/main.py" in names

    runs = fx.get(f"/v1/factory/projects/{pid}/agent-runs", headers=h).json()
    agents = {r["agent"] for r in runs}
    assert {"Project Manager", "Business Analyst", "Solution Architect", "Database Architect", "UI/UX Designer",
            "Prototype Generator", "Database Developer", "Backend Developer", "Frontend Developer", "Code Reviewer",
            "Security Reviewer", "QA Engineer", "Playwright Automation Engineer", "Documentation Agent",
            "Release Manager"} <= agents
    assert all(r["provider"] == "offline" for r in runs)
    usage = fx.get("/v1/factory/usage", headers=h).json()
    assert usage["totals"]["runs"] == len(runs) and usage["totals"]["cost_usd"] == 0
    audit = fx.get(f"/v1/factory/projects/{pid}/audit", headers=h).json()
    assert any(a["action"] == "factory.approval" for a in audit)


def test_stale_hash_is_rejected_and_edit_invalidates_approval(fx, owner):
    h = owner["h"]
    pid = create(fx, h)["id"]
    srs_sha = gate(detail(fx, pid, h), "REQUIREMENTS")["subject"]["sha256"]
    r = decide(fx, pid, h, "REQUIREMENTS", sha="0" * 64)
    assert r.status_code == 409
    # Edit the SRS: new version, new hash -> the hash the reviewer saw no longer matches.
    srs = fx.get(f"/v1/factory/projects/{pid}/artifacts/{detail(fx, pid, h)['artifacts']['SRS']['id']}", headers=h).json()["data"]
    srs["summary"] += " (edited)"
    assert fx.put(f"/v1/factory/projects/{pid}/srs", json=srs, headers=h).status_code == 200
    assert decide(fx, pid, h, "REQUIREMENTS", sha=srs_sha).status_code == 409
    assert decide(fx, pid, h, "REQUIREMENTS").status_code == 200


def test_changed_prototype_invalidates_prototype_approval(fx, owner):
    h = owner["h"]
    pid = create(fx, h)["id"]
    to_stage(fx, pid, h, "PROTOTYPE")
    assert decide(fx, pid, h, "PROTOTYPE").status_code == 200
    assert gate(detail(fx, pid, h), "PROTOTYPE")["approved"] is True
    # Brief changed -> back to requirements; production code cannot be authorized.
    assert fx.patch(f"/v1/factory/projects/{pid}", json={"description": "Something else entirely"}, headers=h).status_code == 200
    assert detail(fx, pid, h)["status"] == "REQUIREMENTS"
    assert decide(fx, pid, h, "GENERATE_PRODUCTION_CODE").status_code == 409


def test_request_changes_regenerates_new_version(fx, owner):
    h = owner["h"]
    pid = create(fx, h)["id"]
    to_stage(fx, pid, h, "PROTOTYPE")
    v1 = gate(detail(fx, pid, h), "PROTOTYPE")["subject"]
    assert decide(fx, pid, h, "PROTOTYPE", "REQUEST_CHANGES").status_code == 422  # comment required
    assert decide(fx, pid, h, "PROTOTYPE", "REQUEST_CHANGES", comment="Add a calendar").status_code == 200
    v2 = gate(detail(fx, pid, h), "PROTOTYPE")["subject"]
    assert v2["version"] == v1["version"] + 1
    assert decide(fx, pid, h, "PROTOTYPE", sha=v1["sha256"]).status_code == 409


def test_members_and_viewers_cannot_approve(fx, owner):
    h = owner["h"]
    ctx = fx.get("/v1/factory/context", headers=h).json()
    org = ctx["orgs"][0]["id"]
    pid = create(fx, h, org_id=org)["id"]
    member = add_member(fx, org, "member", "m@example.com")
    viewer = add_member(fx, org, "viewer", "v@example.com")
    admin = add_member(fx, org, "admin", "a@example.com")
    assert decide(fx, pid, member["h"], "REQUIREMENTS").status_code == 403
    assert decide(fx, pid, viewer["h"], "REQUIREMENTS").status_code == 403
    assert fx.post("/v1/factory/projects", json={**BRIEF, "org_id": org}, headers=viewer["h"]).status_code == 403
    assert fx.get(f"/v1/factory/projects/{pid}", headers=viewer["h"]).status_code == 200  # read is fine
    assert decide(fx, pid, admin["h"], "REQUIREMENTS").status_code == 200


def test_tenant_isolation(fx, owner):
    pid = create(fx, owner["h"])["id"]
    other = auth(uuid.uuid4(), "eve@example.com")
    for path in ("", "/artifacts", "/agent-runs", "/audit", "/files", "/bugs", "/delivery/download"):
        assert fx.get(f"/v1/factory/projects/{pid}{path}", headers=other).status_code == 404, path
    assert fx.post(f"/v1/factory/projects/{pid}/decisions", headers=other,
                   json={"gate": "REQUIREMENTS", "decision": "APPROVE", "artifact_sha256": "a" * 64}).status_code == 404
    assert fx.get("/v1/factory/projects", headers=other).json() == []
    ctx = fx.get("/v1/factory/context", headers=owner["h"]).json()
    r = fx.post("/v1/factory/projects", json={**BRIEF, "org_id": ctx["orgs"][0]["id"]}, headers=other)
    assert r.status_code == 404


def test_action_gates_only_accept_approve_and_wrong_stage(fx, owner):
    h = owner["h"]
    pid = create(fx, h)["id"]
    # Not in the right stage yet.
    assert decide(fx, pid, h, "ARCHITECTURE", sha="a" * 64).status_code == 409
    to_stage(fx, pid, h, "GENERATE_PRODUCTION_CODE")
    assert decide(fx, pid, h, "GENERATE_PRODUCTION_CODE", "REJECT", comment="no").status_code == 422


def test_file_reads_are_confined(fx, owner):
    h = owner["h"]
    pid = create(fx, h)["id"]
    for bad in ("../../etc/passwd", "..\\x", "C:/Windows/win.ini", ".git/config"):
        assert fx.get(f"/v1/factory/projects/{pid}/files/content", params={"path": bad}, headers=h).status_code == 404


def test_workspace_rejects_unsafe_generated_files(tmp_path, monkeypatch):
    import pytest

    from app.core.config import get_settings
    from app.factory.agents.outputs import GeneratedFile
    monkeypatch.setenv("FACTORY_WORKSPACE_ROOT", str(tmp_path))
    get_settings.cache_clear()
    pid = uuid.uuid4()
    for path in ("../evil.py", "/abs.py", "a/.git/hooks/pre-commit", "run.bat", "tool.exe", "x/script.ps1"):
        with pytest.raises(workspace.WorkspaceError):
            workspace.write_files(pid, [GeneratedFile(path=path, content="x")])
    with pytest.raises(workspace.WorkspaceError):  # all-or-nothing
        workspace.write_files(pid, [GeneratedFile(path="ok.py", content="x"), GeneratedFile(path="bad.exe", content="x")])
    assert not (workspace.project_dir(pid) / "ok.py").exists()
    get_settings.cache_clear()


def test_dev_login_only_outside_production(fx, monkeypatch):
    r = fx.post("/v1/factory/dev-login", json={"email": "Dev@Example.com"})
    assert r.status_code == 200
    tok = r.json()["access_token"]
    assert fx.get("/v1/factory/context", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    # Dev tokens are not accepted by the rest of NOVA's API.
    assert fx.get("/v1/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401


def test_docker_command_is_locked_down():
    from pathlib import Path

    from app.factory.executor import DockerExecutor, Step
    cmd = DockerExecutor().command(Step("t", "python", "backend", ["{python}", "-m", "pytest"]), Path("."))
    for flag in ("--cap-drop", "ALL", "no-new-privileges", "--read-only", "--pids-limit"):
        assert flag in cmd
    assert cmd[cmd.index("--network") + 1] == "none"


def test_dev_login_disabled_in_production():
    from app.core.config import Settings
    s = Settings(environment="production", database_url="postgresql+psycopg://u:p@h/db",
                 supabase_url="https://x.supabase.co", cors_origins=["https://nova.example"])
    assert s.dev_login_allowed is False
    import pytest
    with pytest.raises(ValueError):
        Settings(environment="production", database_url="postgresql+psycopg://u:p@h/db",
                 supabase_url="https://x.supabase.co", cors_origins=["https://nova.example"], factory_execution_mode="local")
