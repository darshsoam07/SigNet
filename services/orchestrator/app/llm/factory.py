"""Build the adapter selected by settings. Replay unless live is set."""

from app.config import LlmMode, LlmProvider, Settings
from app.llm.anthropic_provider import AnthropicAdapter
from app.llm.base import LlmAdapter
from app.llm.openai_provider import OpenAiAdapter
from app.llm.replay import ReplayAdapter


def build_llm_adapter(settings: Settings) -> LlmAdapter:
    settings.validate()
    if settings.llm_mode is LlmMode.REPLAY:
        return ReplayAdapter()
    if settings.llm_provider is LlmProvider.OPENAI:
        return OpenAiAdapter(
            api_key=settings.openai_api_key,
            model=settings.openai_model,
            base_url=settings.openai_base_url,
            provider_name="openai",
            timeout_seconds=settings.llm_timeout_seconds,
        )
    if settings.llm_provider is LlmProvider.ANTHROPIC:
        return AnthropicAdapter(
            api_key=settings.anthropic_api_key,
            model=settings.anthropic_model,
            base_url=settings.anthropic_base_url,
            timeout_seconds=settings.llm_timeout_seconds,
        )
    # Local OpenAI-compatible endpoint (Ollama, vLLM, LM Studio, ...).
    return OpenAiAdapter(
        api_key=settings.local_llm_api_key,
        model=settings.local_llm_model,
        base_url=settings.local_llm_base_url,
        provider_name="local",
        timeout_seconds=settings.llm_timeout_seconds,
    )
