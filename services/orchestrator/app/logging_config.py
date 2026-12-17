"""Structured JSON logging with secret scrubbing.

Every log record is one JSON object per line: timestamp, level, logger,
message, plus any structured fields passed via ``extra={"fields": {...}}``.
Secrets are scrubbed twice over — by field name (api_key, authorization,
token, ...) and by value pattern (``sk-...``, bearer tokens, credentials
embedded in MongoDB/Redis URIs) — so a credential cannot reach the log
stream through a message string or a nested payload.
"""

import json
import logging
import re
import sys
from datetime import UTC, datetime
from typing import Any

REDACTED = "[REDACTED]"

_SENSITIVE_KEYS = frozenset(
    {
        "api_key",
        "apikey",
        "authorization",
        "auth",
        "cookie",
        "credential",
        "credentials",
        "openai_api_key",
        "anthropic_api_key",
        "local_llm_api_key",
        "password",
        "secret",
        "token",
        "access_token",
        "refresh_token",
    }
)

_VALUE_PATTERNS = [
    # OpenAI / Anthropic style keys.
    re.compile(r"sk-(?:ant-)?[A-Za-z0-9_\-]{8,}"),
    # Bearer tokens.
    re.compile(r"(?i)bearer\s+[A-Za-z0-9._\-]+"),
    # Credentials in connection URIs: scheme://user:pass@host
    re.compile(r"(?i)(mongodb(?:\+srv)?|redis|rediss|amqp|postgres(?:ql)?)://[^@\s/]+@"),
]


def scrub_text(value: str) -> str:
    scrubbed = value
    for pattern in _VALUE_PATTERNS:
        if pattern.pattern.startswith("(?i)(mongodb"):
            scrubbed = pattern.sub(r"\1://[REDACTED]@", scrubbed)
        elif "bearer" in pattern.pattern:
            scrubbed = pattern.sub("Bearer [REDACTED]", scrubbed)
        else:
            scrubbed = pattern.sub(REDACTED, scrubbed)
    return scrubbed


def scrub(value: Any) -> Any:
    """Recursively scrub a structured value for logging."""
    if isinstance(value, dict):
        return {
            key: REDACTED if key.lower() in _SENSITIVE_KEYS else scrub(item)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [scrub(item) for item in value]
    if isinstance(value, str):
        return scrub_text(value)
    return value


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": scrub_text(record.getMessage()),
        }
        fields = getattr(record, "fields", None)
        if isinstance(fields, dict) and fields:
            payload.update(scrub(fields))
        if record.exc_info and record.exc_info[0] is not None:
            payload["exception"] = scrub_text(self.formatException(record.exc_info))
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    # Uvicorn's own loggers propagate into the JSON stream.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        logger.handlers = []
        logger.propagate = True
