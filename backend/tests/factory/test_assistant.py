"""NOVA chat/voice commands for the factory: they reuse the API checks and never record approvals."""
from tests.factory.conftest import add_member


def say(client, h, text):
    r = client.post("/v1/factory/assistant", json={"text": text}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_normal_chat_is_not_claimed(fx, owner):
    for text in ("What time is it?", "Tell me a joke", "open the window please", "how is the weather"):
        assert say(fx, owner["h"], text)["handled"] is False


def test_create_status_and_approval_only_opens_dialog(fx, owner):
    out = say(fx, owner["h"], "Hey Nova, build me a mobile app for clinic appointment booking with reminders")
    assert out["handled"] and out["navigate"].startswith("/app/factory/projects/")
    pid = out["project_id"]
    p = fx.get(f"/v1/factory/projects/{pid}", headers=owner["h"]).json()
    assert p["name"] == "Clinic Appointment Booking With Reminders"
    assert set(p["platforms"]) == {"Android", "iOS"}
    assert p["status"] == "REQUIREMENTS_REVIEW"  # inline worker ran the analysis

    assert "Clinic Appointment" in say(fx, owner["h"], "list my projects")["reply"]
    assert "requirements approval" in say(fx, owner["h"], "what needs my approval?")["reply"].lower()
    assert "requirements review" in say(fx, owner["h"], "what's the status of clinic appointment booking with reminders")["reply"]

    out = say(fx, owner["h"], "approve the requirements")
    assert out["navigate"].endswith("/requirements?decide=REQUIREMENTS")
    assert out["decide"] == {"project_id": pid, "gate": "REQUIREMENTS"}
    # Nothing was recorded: the gate is still pending until the user clicks in the dialog.
    p = fx.get(f"/v1/factory/projects/{pid}", headers=owner["h"]).json()
    assert p["approvals"] == [] and p["pending_gates"] == ["REQUIREMENTS"]
    audit = fx.get(f"/v1/factory/projects/{pid}/audit", headers=owner["h"]).json()
    assert not any("decision" in a["action"] or "approv" in a["action"] for a in audit)


def test_actions_respect_gates_and_roles(fx, owner):
    pid = say(fx, owner["h"], "create a project called Ledger for invoices")["project_id"]
    out = say(fx, owner["h"], "start development for Ledger")
    assert out["handled"] and "can't do that" in out["reply"]
    out = say(fx, owner["h"], "run the tests on Ledger")
    assert "can't do that" in out["reply"]

    org = fx.get(f"/v1/factory/projects/{pid}", headers=owner["h"]).json()["org_id"]
    viewer = add_member(fx, org, "member", "m@example.com")
    out = say(fx, viewer["h"], "approve the requirements for Ledger")
    assert "needs an owner or admin" in out["reply"] and "decide" not in out


def test_other_tenants_projects_are_invisible(fx, owner):
    say(fx, owner["h"], "create a project called Secret Payroll for salaries")
    from tests.factory.conftest import auth
    import uuid
    stranger = auth(uuid.uuid4(), "x@example.com")
    out = say(fx, stranger, "open Secret Payroll project")
    assert "Secret Payroll" not in out["reply"] and "no factory projects" in out["reply"]
