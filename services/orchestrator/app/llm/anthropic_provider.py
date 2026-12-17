"""Anthropic Messages API adapter."""

import httpx

from packages.contracts.schemas import AgentDomain

from app.llm.base import (
    TURN_JSON_INSTRUCTION,
    LlmAdapter,
    LlmError,
    LlmResult,
    TokenUsage,
    parse_turn_draft,
)

ANTHROPIC_VERSION = "2023-06-01"


class AnthropicAdapter(LlmAdapter):
    provider_name = "anthropic"

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        base_url: str = "https://api.anthropic.com",
        timeout_seconds: float = 60.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.model_name = model
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._client = httpx.AsyncClient(
            timeout=timeout_seconds, transport=transport, trust_env=False
        )

    async def complete_turn(
        self, *, domain: AgentDomain, system_prompt: str, prompt: str
    ) -> LlmResult:
        headers = {
            "Content-Type": "application/json",
            "x-api-key": self._api_key,
            "anthropic-version": ANTHROPIC_VERSION,
        }
        body = {
            "model": self.model_name,
            "max_tokens": 2048,
            "temperature": 0,
            "system": f"{system_prompt}\n\n{TURN_JSON_INSTRUCTION}",
            "messages": [{"role": "user", "content": prompt}],
        }
        try:
            response = await self._client.post(
                f"{self._base_url}/v1/messages", headers=headers, json=body
            )
        except httpx.HTTPError as exc:
            raise LlmError(f"anthropic request failed: {exc}") from exc
        if response.status_code != 200:
            raise LlmError(
                f"anthropic returned HTTP {response.status_code}: "
                f"{response.text[:500]}"
            )
        payload = response.json()
        text_parts = [
            block.get("text", "")
            for block in payload.get("content", [])
            if isinstance(block, dict) and block.get("type") == "text"
        ]
        if not text_parts:
            raise LlmError("anthropic response had no text content")
        usage_payload = payload.get("usage") or {}
        usage = TokenUsage(
            input_tokens=int(usage_payload.get("input_tokens", 0)),
            output_tokens=int(usage_payload.get("output_tokens", 0)),
        )
        return LlmResult(
            draft=parse_turn_draft("\n".join(text_parts)),
            usage=usage,
            provider=self.provider_name,
            model=self.model_name,
        )

    async def aclose(self) -> None:
        await self._client.aclose()
