"""Environment-driven settings for the orchestrator.

``LLM_MODE=replay`` is the default everywhere (ADR 0001). ``LLM_MODE=live``
is an explicit opt-in: the selected provider's credentials must be present
or the service refuses to start. There is no silent fallback from live to
replay and no implicit path from a fresh clone to a billed API call.
"""

import os
from dataclasses import dataclass, field
from enum import StrEnum


class LlmMode(StrEnum):
    REPLAY = "replay"
    LIVE = "live"


class LlmProvider(StrEnum):
    OPENAI = "openai"
    ANTHROPIC = "anthropic"
    LOCAL = "local"


MIN_LIVE_SECRET_LENGTH = 16


def _env(name: str, default: str = "") -> str:
    value = os.environ.get(name, "").strip()
    return value if value else default


def _env_float(name: str, default: float) -> float:
    raw = _env(name, str(default))
    try:
        return float(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be a number, got {raw!r}") from None


def _env_int(name: str, default: int) -> int:
    raw = _env(name, str(default))
    try:
        return int(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be an integer, got {raw!r}") from None


@dataclass(frozen=True)
class Settings:
    llm_mode: LlmMode = LlmMode.REPLAY
    mongodb_uri: str = "mongodb://127.0.0.1:27017/signet"
    mongodb_db: str = "signet"
    redis_url: str = "redis://127.0.0.1:6379/0"

    # Live-provider selection. Ignored in replay mode.
    llm_provider: LlmProvider = LlmProvider.OPENAI
    openai_api_key: str = field(default="", repr=False)
    openai_model: str = "gpt-4o-mini"
    openai_base_url: str = "https://api.openai.com/v1"
    anthropic_api_key: str = field(default="", repr=False)
    anthropic_model: str = "claude-sonnet-4-5"
    anthropic_base_url: str = "https://api.anthropic.com"
    # Local OpenAI-compatible endpoint (Ollama, vLLM, LM Studio, ...).
    local_llm_base_url: str = "http://127.0.0.1:11434/v1"
    local_llm_model: str = "llama3.1"
    local_llm_api_key: str = field(default="", repr=False)

    llm_timeout_seconds: float = 60.0
    # Hard per-run token cap (0 = unlimited). Spend is always recorded
    # in token_spend; exceeding the cap fails the run before any
    # proposed action reaches the approval gate.
    token_spend_cap_per_run: int = 0
    # Browser origins allowed to call the API (the Next.js web app).
    cors_allow_origins: tuple[str, ...] = (
        "http://127.0.0.1:3000",
        "http://localhost:3000",
    )
    # Approval gate signing + auth. Dev defaults keep the local replay
    # demo working; live mode refuses to start with them (see validate).
    approval_signing_secret: str = field(
        default="dev-only-approval-signing-secret-change-me", repr=False
    )
    auth_jwt_secret: str = field(
        default="dev-only-auth-jwt-secret-change-me", repr=False
    )
    auth_allow_dev_tokens: bool = False
    log_level: str = "INFO"
    otel_service_name: str = "signet-orchestrator"
    otel_exporter_otlp_endpoint: str = ""

    @property
    def active_model(self) -> str:
        if self.llm_mode is LlmMode.REPLAY:
            return "replay-fixtures"
        return {
            LlmProvider.OPENAI: self.openai_model,
            LlmProvider.ANTHROPIC: self.anthropic_model,
            LlmProvider.LOCAL: self.local_llm_model,
        }[self.llm_provider]

    @property
    def active_provider_name(self) -> str:
        if self.llm_mode is LlmMode.REPLAY:
            return "replay"
        return self.llm_provider.value

    def validate(self) -> None:
        if self.llm_timeout_seconds <= 0:
            raise RuntimeError("LLM_TIMEOUT_SECONDS must be greater than 0")
        if self.token_spend_cap_per_run < 0:
            raise RuntimeError(
                "TOKEN_SPEND_CAP_PER_RUN must be 0 (unlimited) or positive"
            )
        if self.llm_mode is not LlmMode.LIVE:
            return
        if (
            not self.approval_signing_secret
            or self.approval_signing_secret.startswith("dev-only-")
            or len(self.approval_signing_secret) < MIN_LIVE_SECRET_LENGTH
        ):
            raise RuntimeError(
                "LLM_MODE=live requires a real APPROVAL_SIGNING_SECRET "
                f"(at least {MIN_LIVE_SECRET_LENGTH} characters, not the dev default); "
                "refusing to start"
            )
        if (
            not self.auth_jwt_secret
            or self.auth_jwt_secret.startswith("dev-only-")
            or len(self.auth_jwt_secret) < MIN_LIVE_SECRET_LENGTH
        ):
            raise RuntimeError(
                "LLM_MODE=live requires a real AUTH_JWT_SECRET "
                f"(at least {MIN_LIVE_SECRET_LENGTH} characters, not the dev default); "
                "refusing to start"
            )
        if self.auth_allow_dev_tokens:
            raise RuntimeError(
                "AUTH_ALLOW_DEV_TOKENS must be false in live mode"
            )
        if self.llm_provider is LlmProvider.OPENAI and not self.openai_api_key:
            raise RuntimeError(
                "LLM_MODE=live with LLM_PROVIDER=openai requires "
                "OPENAI_API_KEY; refusing to start without it"
            )
        if self.llm_provider is LlmProvider.ANTHROPIC and not self.anthropic_api_key:
            raise RuntimeError(
                "LLM_MODE=live with LLM_PROVIDER=anthropic requires "
                "ANTHROPIC_API_KEY; refusing to start without it"
            )
        if self.llm_provider is LlmProvider.LOCAL and not self.local_llm_base_url:
            raise RuntimeError(
                "LLM_MODE=live with LLM_PROVIDER=local requires "
                "LOCAL_LLM_BASE_URL; refusing to start without it"
            )

    @classmethod
    def from_env(cls) -> "Settings":
        raw_mode = _env("LLM_MODE", LlmMode.REPLAY.value).lower()
        try:
            llm_mode = LlmMode(raw_mode)
        except ValueError:
            raise RuntimeError(
                f"LLM_MODE must be 'replay' or 'live', got {raw_mode!r}"
            ) from None

        raw_provider = _env("LLM_PROVIDER", LlmProvider.OPENAI.value).lower()
        try:
            llm_provider = LlmProvider(raw_provider)
        except ValueError:
            raise RuntimeError(
                "LLM_PROVIDER must be 'openai', 'anthropic' or 'local', "
                f"got {raw_provider!r}"
            ) from None

        settings = cls(
            llm_mode=llm_mode,
            mongodb_uri=_env(
                "MONGODB_URI", "mongodb://127.0.0.1:27017/signet"
            ),
            mongodb_db=_env("MONGODB_DB", "signet"),
            redis_url=_env("REDIS_URL", "redis://127.0.0.1:6379/0"),
            llm_provider=llm_provider,
            openai_api_key=_env("OPENAI_API_KEY"),
            openai_model=_env("OPENAI_MODEL", "gpt-4o-mini"),
            openai_base_url=_env("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            anthropic_api_key=_env("ANTHROPIC_API_KEY"),
            anthropic_model=_env("ANTHROPIC_MODEL", "claude-sonnet-4-5"),
            anthropic_base_url=_env(
                "ANTHROPIC_BASE_URL", "https://api.anthropic.com"
            ),
            local_llm_base_url=_env(
                "LOCAL_LLM_BASE_URL", "http://127.0.0.1:11434/v1"
            ),
            local_llm_model=_env("LOCAL_LLM_MODEL", "llama3.1"),
            local_llm_api_key=_env("LOCAL_LLM_API_KEY"),
            llm_timeout_seconds=_env_float("LLM_TIMEOUT_SECONDS", 60.0),
            token_spend_cap_per_run=_env_int("TOKEN_SPEND_CAP_PER_RUN", 0),
            cors_allow_origins=tuple(
                origin.strip()
                for origin in _env(
                    "CORS_ALLOW_ORIGINS",
                    "http://127.0.0.1:3000,http://localhost:3000",
                ).split(",")
                if origin.strip()
            ),
            approval_signing_secret=_env(
                "APPROVAL_SIGNING_SECRET",
                "dev-only-approval-signing-secret-change-me",
            ),
            auth_jwt_secret=_env(
                "AUTH_JWT_SECRET", "dev-only-auth-jwt-secret-change-me"
            ),
            auth_allow_dev_tokens=_env("AUTH_ALLOW_DEV_TOKENS", "false").lower()
            in ("1", "true", "yes"),
            log_level=_env("LOG_LEVEL", "INFO").upper(),
            otel_service_name=_env(
                "OTEL_SERVICE_NAME", "signet-orchestrator"
            ),
            otel_exporter_otlp_endpoint=_env("OTEL_EXPORTER_OTLP_ENDPOINT"),
        )
        settings.validate()
        return settings
