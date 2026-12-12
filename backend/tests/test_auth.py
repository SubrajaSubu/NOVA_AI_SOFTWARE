import uuid

import pytest

from tests.conftest import make_token


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def test_me_requires_token(client):
    r = client.get("/v1/me")
    assert r.status_code == 401
    assert r.headers["WWW-Authenticate"] == "Bearer"


def test_me_creates_user_on_first_login(client, user_a):
    r = client.get("/v1/me", headers=user_a["headers"])
    assert r.status_code == 200
    assert r.json()["id"] == str(user_a["id"])
    assert r.json()["email"] == "alice@example.com"


@pytest.mark.parametrize("token", [
    "not-a-jwt",
    make_token(uuid.uuid4(), exp_delta=-3600),                     # expired
    make_token(uuid.uuid4(), aud="anon"),                          # wrong audience
    make_token(uuid.uuid4(), iss="https://evil.example/auth/v1"),  # wrong issuer
    make_token(uuid.uuid4(), secret="another-secret-that-is-at-least-32-bytes-long"),  # forged
    make_token("not-a-uuid"),                                      # bad subject
])
def test_bad_tokens_rejected(client, token):
    assert client.get("/v1/me", headers=_auth(token)).status_code == 401


def test_alg_none_rejected(client):
    import jwt
    tok = jwt.encode({"sub": str(uuid.uuid4()), "aud": "authenticated", "exp": 9999999999}, None, algorithm="none")
    assert client.get("/v1/me", headers=_auth(tok)).status_code == 401
