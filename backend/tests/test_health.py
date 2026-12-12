def test_health_ok(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_security_headers(client):
    r = client.get("/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.headers["X-Request-ID"]


def test_oversized_request_id_replaced(client):
    r = client.get("/health", headers={"X-Request-ID": "x" * 500})
    assert len(r.headers["X-Request-ID"]) == 32
