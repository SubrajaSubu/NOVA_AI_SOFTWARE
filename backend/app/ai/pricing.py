"""Token prices (USD per million tokens) for cost tracking.

Only prices we can state with confidence are built in (Anthropic first-party list prices). Anything else is
reported as "unpriced" (cost None) unless you add it with FACTORY_PRICING in backend/.env, e.g.
FACTORY_PRICING={"gemini-2.5-flash": {"input": 0.30, "output": 2.50}}
"""
from __future__ import annotations

from app.core.config import get_settings

# input, output, cache_read (cache writes are billed at 1.25x input for the 5-minute TTL).
BUILT_IN: dict[str, dict[str, float]] = {
    "claude-fable-5-2": {"input": 8.0, "output": 40.0, "cache_read": 0.20},
    "claude-opus-5-5": {"input": 4.0, "output": 20.0, "cache_read": 0.20},
    "claude-opus-5": {"input": 5.0, "output": 25.0},
    "claude-opus-4-8": {"input": 5.0, "output": 25.0},
    "claude-sonnet-5-5": {"input": 2.0, "output": 10.0, "cache_read": 0.10},
    "claude-sonnet-5": {"input": 2.0, "output": 10.0},
    "claude-haiku-5-5": {"input": 0.10, "output": 0.50},
    "templates": {"input": 0.0, "output": 0.0},  # offline mode
}


def price_for(model: str) -> dict[str, float] | None:
    custom = get_settings().factory_pricing
    if model in custom:
        return custom[model]
    if model in BUILT_IN:
        return BUILT_IN[model]
    # Server-side fallbacks may answer with a dated/variant id: match on the known prefix.
    for known, price in BUILT_IN.items():
        if model.startswith(known):
            return price
    return None


def cost_usd(model: str, input_tokens: int, output_tokens: int, cache_read: int = 0, cache_write: int = 0) -> float | None:
    p = price_for(model)
    if p is None:
        return None
    inp = p.get("input", 0.0)
    read = p.get("cache_read", inp * 0.1)
    write = p.get("cache_write", inp * 1.25)
    total = (input_tokens * inp + output_tokens * p.get("output", 0.0) + cache_read * read + cache_write * write) / 1_000_000
    return round(total, 6)
