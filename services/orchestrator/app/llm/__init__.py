"""Provider-agnostic LLM adapter: replay fixtures, OpenAI, Anthropic,
and local OpenAI-compatible endpoints behind one interface."""

from app.llm.base import LlmAdapter, LlmError, LlmResult, LlmTurnDraft, TokenUsage
from app.llm.factory import build_llm_adapter

__all__ = [
    "LlmAdapter",
    "LlmError",
    "LlmResult",
    "LlmTurnDraft",
    "TokenUsage",
    "build_llm_adapter",
]
