from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All configuration comes from environment variables or backend/.env."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Nova AI API"
    environment: str = Field(default="development", pattern="^(development|test|production)$")
    database_url: str = "sqlite:///./nova_dev.db"
    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    jwt_audience: str = "authenticated"
    cors_origins: list[str] = ["http://localhost:3000"]
    gemini_api_key: str = ""
    # First entry is the default. Override with GEMINI_MODELS='["model-a","model-b"]' as Google renames models.
    gemini_models: list[str] = ["gemini-2.5-flash", "gemini-2.5-pro"]
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    chat_requests_per_minute: int = 20

    # --- Software Factory (additive; does not affect chat/voice) -----------------------------------
    factory_enabled: bool = True
    # auto: anthropic -> gemini -> openai -> openai_compatible -> offline, by which credentials are set.
    factory_llm_provider: Literal["auto", "anthropic", "gemini", "openai", "openai_compatible", "offline"] = "auto"
    factory_model: str = ""  # empty = provider default
    factory_effort: Literal["low", "medium", "high", "xhigh", "max"] = "high"
    factory_max_tokens: int = 64000
    factory_fallbacks: str = "default"  # Claude server-side refusal fallback; "" disables
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = ""
    local_llm_base_url: str = ""  # e.g. http://localhost:11434/v1 (Ollama, LM Studio, vLLM)
    local_llm_model: str = ""
    local_llm_api_key: str = ""
    # Optional per-model prices (USD per million tokens), e.g. {"my-model": {"input": 1, "output": 2}}
    factory_pricing: dict[str, dict[str, float]] = {}
    factory_workspace_root: str = ""  # empty = <repo>/factory-workspaces
    # thread: background worker inside the API; inline: run jobs in the request (tests); off: external worker
    factory_worker_mode: Literal["", "thread", "inline", "off"] = ""
    factory_worker_poll_seconds: float = 1.0
    # disabled: generated code never runs. docker: disposable containers. local: dev only, runs on this machine.
    factory_execution_mode: Literal["disabled", "docker", "local"] = "disabled"
    factory_execution_timeout_seconds: int = 900
    factory_run_frontend_build: bool = True
    factory_run_e2e_tests: bool = False
    # Development-only local sign-in for the factory when Supabase is not configured. Refused in production.
    dev_login_enabled: bool = True
    dev_login_secret: str = ""

    @property
    def resolved_worker_mode(self) -> str:
        if self.factory_worker_mode:
            return self.factory_worker_mode
        return "inline" if self.environment == "test" else "thread"

    @property
    def dev_login_allowed(self) -> bool:
        return self.dev_login_enabled and self.environment in ("development", "test")

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @model_validator(mode="after")
    def _check_production(self) -> "Settings":
        if self.is_production:
            if self.database_url.startswith("sqlite"):
                raise ValueError("SQLite is not allowed in production; set DATABASE_URL.")
            if not self.supabase_url:
                raise ValueError("SUPABASE_URL is required in production.")
            if "*" in self.cors_origins:
                raise ValueError("Wildcard CORS origin is not allowed in production.")
            if self.factory_execution_mode == "local":
                raise ValueError("FACTORY_EXECUTION_MODE=local runs generated code on the host; not allowed in production.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
