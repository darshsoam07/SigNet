"""OpenAI Chat Completions adapter.

Also serves local OpenAI-compatible endpoints (Ollama, vLLM, LM Studio):
they speak the same wire format, so the local provider is this adapter
pointed at a different base URL with an optional key.
"""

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


class OpenAiAdapter(LlmAdapter):
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        base_url: str,
        provider_name: str = "openai",
        timeout_seconds: float = 60.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.provider_name = provider_name
        self.model_name = model
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._client = httpx.AsyncClient(
            timeout=timeout_seconds, transport=transport, trust_env=False
        )

    async def complete_turn(
        self, *, domain: AgentDomain, system_prompt: str, prompt: str
    ) -> LlmResult:
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        body = {
            "model": self.model_name,
            "messages": [
                {
                    "role": "system",
                    "content": f"{system_prompt}\n\n{TURN_JSON_INSTRUCTION}",
                },
                {"role": "user", "content": prompt},
            ],
            "response_format": {"type": "json_object"},
            "temperature": 0,
        }
        try:
            response = await self._client.post(
                f"{self._base_url}/chat/completions", headers=headers, json=body
            )
        except httpx.HTTPError as exc:
            raise LlmError(f"{self.provider_name} request failed: {exc}") from exc
        if response.status_code != 200:
            raise LlmError(
                f"{self.provider_name} returned HTTP {response.status_code}: "
                f"{response.text[:500]}"
            )
        payload = response.json()
        try:
            content = payload["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise LlmError(
                f"{self.provider_name} response had no message content"
            ) from exc
        usage_payload = payload.get("usage") or {}
        usage = TokenUsage(
            input_tokens=int(usage_payload.get("prompt_tokens", 0)),
            output_tokens=int(usage_payload.get("completion_tokens", 0)),
        )
        return LlmResult(
            draft=parse_turn_draft(content),
            usage=usage,
            provider=self.provider_name,
            model=self.model_name,
        )

    async def aclose(self) -> None:
        await self._client.aclose()
