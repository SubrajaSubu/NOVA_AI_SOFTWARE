import uuid


def _create(client, user, name="Acme Labs"):
    r = client.post("/v1/orgs", json={"name": name}, headers=user["headers"])
    assert r.status_code == 201, r.text
    return r.json()


def test_create_and_list_org(client, user_a):
    org = _create(client, user_a)
    assert org["role"] == "owner"
    assert org["slug"].startswith("acme-labs-")
    listed = client.get("/v1/orgs", headers=user_a["headers"]).json()
    assert [o["id"] for o in listed] == [org["id"]]


def test_org_name_validation(client, user_a):
    for bad in ["", "x", "y" * 121]:
        r = client.post("/v1/orgs", json={"name": bad}, headers=user_a["headers"])
        assert r.status_code == 422


def test_cross_tenant_read_blocked(client, user_a, user_b):
    org = _create(client, user_a)
    r = client.get(f"/v1/orgs/{org['id']}", headers=user_b["headers"])
    assert r.status_code == 404
    assert client.get("/v1/orgs", headers=user_b["headers"]).json() == []


def test_cross_tenant_write_blocked(client, user_a, user_b):
    org = _create(client, user_a)
    r = client.patch(f"/v1/orgs/{org['id']}", json={"name": "Hacked"}, headers=user_b["headers"])
    assert r.status_code == 404
    assert client.get(f"/v1/orgs/{org['id']}", headers=user_a["headers"]).json()["name"] == "Acme Labs"


def test_unknown_org_is_404(client, user_a):
    assert client.get(f"/v1/orgs/{uuid.uuid4()}", headers=user_a["headers"]).status_code == 404


def test_owner_can_rename(client, user_a):
    org = _create(client, user_a)
    r = client.patch(f"/v1/orgs/{org['id']}", json={"name": "Acme AI"}, headers=user_a["headers"])
    assert r.status_code == 200
    assert r.json()["name"] == "Acme AI"
