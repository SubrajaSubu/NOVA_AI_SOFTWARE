"""Structured-output model providers for the Software Factory.

Agents describe *what* they need (system prompt, shared context, task, a Pydantic output schema) and a provider
returns a validated instance of that schema plus token usage. Credentials stay on the server.

This module is separate from the chat gateway (app/api/routes/chat.py), which is unchanged; it reuses the same
GEMINI_API_KEY / GEMINI_MODELS settings so a NOVA install with Gemini configured gets a working factory too.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from typing import Callable, TypeVar

import httpx
from pydantic import BaseModel

from app.ai.pricing import cost_usd
from app.core.config import Settings, get_settings

T = TypeVar("T", bound=BaseModel)


class LLMError(RuntimeError):
    pass


@dataclass
class LLMResult:
    output: BaseModel
    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0

    @property
    def cost_usd(self) -> float | None:
        return cost_usd(self.model, self.input_tokens, self.output_tokens, self.cache_read_tokens, self.cache_write_tokens)


class LLMProvider:
    name = "base"
    model = ""
    offline = False

    def generate(self, *, system: str, context: str, task: str, schema: type[T], offline: Callable[[], T]) -> LLMResult:
        raise NotImplementedError


class OfflineProvider(LLMProvider):
    """Deterministic templates: the whole pipeline runs without a key, network or cost. Clearly labelled in the UI."""
    name = "offline"
    model = "templates"
    offline = True

    def generate(self, *, system, context, task, schema, offline):
        out = offline()
        return LLMResult(output=schema.model_validate(out.model_dump()), provider=self.name, model=self.model)


def strict_schema(model: type[BaseModel]) -> dict:
    """JSON schema for structured outputs: every object closed and every property required."""
    schema = model.model_json_schema()

    def fix(node):
        if isinstance(node, dict):
            if isinstance(node.get("title"), str):  # annotation, not a property named "title"
                node.pop("title")
            node.pop("default", None)
            if node.get("type") == "object" and "properties" in node:
                node["additionalProperties"] = False
                node["required"] = list(node["properties"].keys())
                for prop in node["properties"].values():
                    fix(prop)
            for key, v in node.items():
                if key != "properties":
                    fix(v)
        elif isinstance(node, list):
            for v in node:
                fix(v)

    fix(schema)
    return schema


def _parse(text: str, schema: type[T], provider: str) -> T:
    text = text.strip()
    if text.startswith("```"):  # some local models wrap JSON in a fence
        text = text.strip("`")
        text = text[text.find("{"):]
    try:
        return schema.model_validate(json.loads(text))
    except Exception as e:  # noqa: BLE001
        raise LLMError(f"{provider} returned output that does not match the {schema.__name__} schema: {e}") from e


def _schema_instruction(schema: type[BaseModel]) -> str:
    return ("\n\nReturn ONLY one JSON object (no prose, no code fence) that validates against this JSON schema:\n"
            + json.dumps(strict_schema(schema)))


# ----------------------------------------------------------------------------------------- Claude
class AnthropicProvider(LLMProvider):
    name = "anthropic"

    def __init__(self, settings: Settings):
        try:
            import anthropic
        except ImportError as e:  # pragma: no cover
            raise LLMError("The anthropic package is not installed: python -m pip install -r requirements.txt") from e
        self._anthropic = anthropic
        kwargs = {"api_key": settings.anthropic_api_key} if settings.anthropic_api_key else {}
        self.client = anthropic.Anthropic(**kwargs)
        self.model = settings.factory_model or "claude-opus-5-5"
        self.settings = settings

    def generate(self, *, system, context, task, schema, offline):
        anthropic, s = self._anthropic, self.settings
        params = dict(
            model=self.model,
            max_tokens=s.factory_max_tokens,
            system=system,
            thinking={"type": "adaptive"},
            output_config={"effort": s.factory_effort,
                           "format": {"type": "json_schema", "schema": strict_schema(schema)}},
            messages=[{"role": "user", "content": [
                # The project context is shared by every agent in a run: cache it.
                {"type": "text", "text": context or "(no prior project context)", "cache_control": {"type": "ephemeral"}},
                {"type": "text", "text": task},
            ]}],
        )
        try:
            if s.factory_fallbacks:
                ctx = self.client.beta.messages.stream(betas=["server-side-fallback-2026-07-01"],
                                                       fallbacks=s.factory_fallbacks, **params)
            else:
                ctx = self.client.messages.stream(**params)
            with ctx as stream:
                message = stream.get_final_message()
        except anthropic.AuthenticationError as e:
            raise LLMError("Claude authentication failed. Set ANTHROPIC_API_KEY in backend/.env or run `ant auth login`.") from e
        except anthropic.PermissionDeniedError as e:
            raise LLMError(f"Claude permission denied: {e.message}") from e
        except anthropic.RateLimitError as e:
            raise LLMError("Claude rate limit reached after retries. Try again later.") from e
        except anthropic.BadRequestError as e:
            raise LLMError(f"Claude rejected the request: {e.message}") from e
        except anthropic.APIStatusError as e:
            raise LLMError(f"Claude API error {e.status_code}: {e.message}") from e
        except anthropic.APIConnectionError as e:
            raise LLMError("Could not reach the Claude API (network error).") from e

        if message.stop_reason == "refusal":
            details = getattr(message, "stop_details", None)
            raise LLMError(f"Claude declined this step ({getattr(details, 'category', None) or 'refusal'}).")
        if message.stop_reason == "max_tokens":
            raise LLMError("Claude's output hit FACTORY_MAX_TOKENS; narrow the project scope or raise the limit.")
        text = "".join(b.text for b in message.content if b.type == "text")
        u = message.usage
        return LLMResult(output=_parse(text, schema, "Claude"), provider=self.name,
                         model=getattr(message, "model", None) or self.model,
                         input_tokens=u.input_tokens or 0, output_tokens=u.output_tokens or 0,
                         cache_read_tokens=getattr(u, "cache_read_input_tokens", 0) or 0,
                         cache_write_tokens=getattr(u, "cache_creation_input_tokens", 0) or 0)


# ----------------------------------------------------------------------------------------- Gemini
class GeminiProvider(LLMProvider):
    """Google Gemini REST API (same key and base URL as NOVA chat)."""
    name = "gemini"

    def __init__(self, settings: Settings):
        self.settings = settings
        self.model = settings.factory_model or (settings.gemini_models[0] if settings.gemini_models else "gemini-2.5-pro")

    def generate(self, *, system, context, task, schema, offline):
        s = self.settings
        url = f"{s.gemini_base_url.rstrip('/')}/models/{self.model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": system + _schema_instruction(schema)}]},
            "contents": [{"role": "user", "parts": [{"text": context or "(no prior project context)"}, {"text": task}]}],
            "generationConfig": {"responseMimeType": "application/json", "maxOutputTokens": min(s.factory_max_tokens, 65536)},
        }
        try:
            r = httpx.post(url, json=body, headers={"x-goog-api-key": s.gemini_api_key}, timeout=600)
        except httpx.HTTPError as e:
            raise LLMError("Could not reach the Gemini API (network error).") from e
        if r.status_code != 200:
            raise LLMError(f"Gemini API error {r.status_code}: {r.text[:300]}")
        data = r.json()
        cands = data.get("candidates") or []
        if not cands:
            raise LLMError("Gemini returned no answer (blocked or empty).")
        text = "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []) if not p.get("thought"))
        u = data.get("usageMetadata", {})
        cached = u.get("cachedContentTokenCount", 0) or 0
        return LLMResult(output=_parse(text, schema, "Gemini"), provider=self.name, model=self.model,
                         input_tokens=(u.get("promptTokenCount", 0) or 0) - cached,
                         output_tokens=(u.get("candidatesTokenCount", 0) or 0) + (u.get("thoughtsTokenCount", 0) or 0),
                         cache_read_tokens=cached)


# ------------------------------------------------------------------------- OpenAI + OpenAI-compatible
class OpenAICompatibleProvider(LLMProvider):
    """OpenAI Chat Completions API, or any local server that speaks it (Ollama, LM Studio, vLLM, llama.cpp)."""

    def __init__(self, settings: Settings, *, local: bool):
        self.settings = settings
        self.local = local
        self.name = "openai_compatible" if local else "openai"
        self.base_url = (settings.local_llm_base_url if local else settings.openai_base_url).rstrip("/")
        self.api_key = settings.local_llm_api_key if local else settings.openai_api_key
        self.model = settings.factory_model or (settings.local_llm_model if local else settings.openai_model)
        if not self.model:
            raise LLMError("Set " + ("LOCAL_LLM_MODEL" if local else "OPENAI_MODEL") + " (or FACTORY_MODEL) in backend/.env.")

    def generate(self, *, system, context, task, schema, offline):
        if self.local:  # broad compatibility: JSON mode + schema in the prompt
            fmt = {"type": "json_object"}
            sys_text = system + _schema_instruction(schema)
        else:
            fmt = {"type": "json_schema", "json_schema": {"name": schema.__name__, "strict": True, "schema": strict_schema(schema)}}
            sys_text = system
        body = {"model": self.model, "response_format": fmt,
                "messages": [{"role": "system", "content": sys_text},
                             {"role": "user", "content": f"{context or '(no prior project context)'}\n\n{task}"}]}
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            r = httpx.post(f"{self.base_url}/chat/completions", json=body, headers=headers, timeout=900)
        except httpx.HTTPError as e:
            raise LLMError(f"Could not reach {self.name} at {self.base_url}.") from e
        if r.status_code != 200:
            raise LLMError(f"{self.name} error {r.status_code}: {r.text[:300]}")
        data = r.json()
        try:
            text = data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError) as e:
            raise LLMError(f"{self.name} returned an unexpected response.") from e
        u = data.get("usage") or {}
        cached = (u.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or 0
        return LLMResult(output=_parse(text, schema, self.name), provider=self.name, model=data.get("model") or self.model,
                         input_tokens=(u.get("prompt_tokens", 0) or 0) - cached,
                         output_tokens=u.get("completion_tokens", 0) or 0, cache_read_tokens=cached)


# ------------------------------------------------------------------------------------------ select
def resolve_provider_name(settings: Settings | None = None) -> str:
    s = settings or get_settings()
    if s.factory_llm_provider != "auto":
        return s.factory_llm_provider
    if s.anthropic_api_key or os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return "anthropic"
    if s.gemini_api_key:
        return "gemini"
    if s.openai_api_key and s.openai_model:
        return "openai"
    if s.local_llm_base_url and s.local_llm_model:
        return "openai_compatible"
    return "offline"


def get_provider(settings: Settings | None = None) -> LLMProvider:
    s = settings or get_settings()
    name = resolve_provider_name(s)
    if name == "anthropic":
        return AnthropicProvider(s)
    if name == "gemini":
        return GeminiProvider(s)
    if name == "openai":
        return OpenAICompatibleProvider(s, local=False)
    if name == "openai_compatible":
        return OpenAICompatibleProvider(s, local=True)
    return OfflineProvider()


def describe_provider(settings: Settings | None = None) -> dict:
    """For the UI. Never includes credentials."""
    s = settings or get_settings()
    name = resolve_provider_name(s)
    try:
        p = get_provider(s)
        return {"provider": p.name, "model": p.model, "offline": p.offline, "error": ""}
    except LLMError as e:
        return {"provider": name, "model": "", "offline": False, "error": str(e)}
