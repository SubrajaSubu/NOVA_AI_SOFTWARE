import base64
import json

import httpx
import pytest

from app.api.routes import chat as chat_mod
from app.core.config import get_settings

USER_MSG = {"messages": [{"role": "user", "content": "Hello"}]}


def _events(text: str) -> list[dict]:
    return [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:")]


@pytest.fixture()
def gemini(client, monkeypatch):
    """Configure a fake Gemini key and route outgoing calls to a mock transport."""
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    get_settings.cache_clear()
    chat_mod._hits.clear()
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-goog-api-key")
        seen["body"] = json.loads(request.content)
        sse = (
            'data: {"candidates":[{"content":{"parts":[{"text":"Hi "}]}}]}\n\n'
            'data: {"candidates":[{"content":{"parts":[{"text":"there"}]}}],'
            '"usageMetadata":{"promptTokenCount":5,"candidatesTokenCount":2}}\n\n'
        )
        return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})

    async def fake_client():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            yield c

    client.app.dependency_overrides[chat_mod.get_http_client] = fake_client
    yield seen
    get_settings.cache_clear()


def test_chat_requires_login(client):
    assert client.post("/v1/chat", json=USER_MSG).status_code == 401
    assert client.get("/v1/chat/models").status_code == 401


def test_chat_without_key_is_503(client, user_a):
    r = client.post("/v1/chat", json=USER_MSG, headers=user_a["headers"])
    assert r.status_code == 503


def test_chat_streams_reply_and_usage(client, user_a, gemini):
    r = client.post("/v1/chat", json=USER_MSG, headers=user_a["headers"])
    assert r.status_code == 200
    ev = _events(r.text)
    assert "".join(e["text"] for e in ev if e["type"] == "delta") == "Hi there"
    assert ev[-1] == {"type": "done", "model": "gemini-2.5-flash", "usage": {"input_tokens": 5, "output_tokens": 2}}
    assert gemini["key"] == "test-key"
    assert "gemini-2.5-flash:streamGenerateContent" in gemini["url"]


def test_assistant_role_and_attachment_are_mapped(client, user_a, gemini):
    pdf = base64.b64encode(b"%PDF-1.4 fake").decode()
    body = {
        "messages": [
            {"role": "user", "content": "Hi"},
            {"role": "assistant", "content": "Hello!"},
            {"role": "user", "content": "Summarise this"},
        ],
        "attachment": {"name": "a.pdf", "mime_type": "application/pdf", "data": pdf},
    }
    assert client.post("/v1/chat", json=body, headers=user_a["headers"]).status_code == 200
    contents = gemini["body"]["contents"]
    assert [c["role"] for c in contents] == ["user", "model", "user"]
    assert contents[-1]["parts"][0] == {"inlineData": {"mimeType": "application/pdf", "data": pdf}}


@pytest.mark.parametrize("body", [
    {"messages": []},
    {"messages": [{"role": "assistant", "content": "x"}]},
    {"messages": [{"role": "user", "content": "   "}]},
    {"messages": [{"role": "system", "content": "x"}]},
    {**USER_MSG, "model": "not-allowed"},
    {**USER_MSG, "attachment": {"name": "x.exe", "mime_type": "application/x-msdownload", "data": "AAAA"}},
    {**USER_MSG, "attachment": {"name": "a.pdf", "mime_type": "application/pdf", "data": "not base64!"}},
])
def test_chat_rejects_bad_input(client, user_a, gemini, body):
    assert client.post("/v1/chat", json=body, headers=user_a["headers"]).status_code == 422


def test_upstream_error_becomes_friendly_event(client, user_a, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    get_settings.cache_clear()
    chat_mod._hits.clear()

    async def failing():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(429, text="quota"))) as c:
            yield c

    client.app.dependency_overrides[chat_mod.get_http_client] = failing
    r = client.post("/v1/chat", json=USER_MSG, headers=user_a["headers"])
    assert _events(r.text) == [{"type": "error", "message": "The AI service is busy. Please try again."}]
    get_settings.cache_clear()


def test_rate_limit(client, user_a, gemini, monkeypatch):
    monkeypatch.setenv("CHAT_REQUESTS_PER_MINUTE", "2")
    get_settings.cache_clear()
    codes = [client.post("/v1/chat", json=USER_MSG, headers=user_a["headers"]).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_models_endpoint(client, user_a, gemini):
    r = client.get("/v1/chat/models", headers=user_a["headers"])
    assert r.json() == {"models": ["gemini-2.5-flash", "gemini-2.5-pro"], "default": "gemini-2.5-flash", "configured": True}
