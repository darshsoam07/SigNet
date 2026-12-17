"""Replay adapter: deterministic fixtures, zero external calls."""

from packages.contracts.schemas import AgentDomain

from app.llm.base import LlmAdapter, LlmResult
from app.llm.fixtures import replay_turn


class ReplayAdapter(LlmAdapter):
    provider_name = "replay"
    model_name = "replay-fixtures"

    async def complete_turn(
        self, *, domain: AgentDomain, system_prompt: str, prompt: str
    ) -> LlmResult:
        draft, usage = replay_turn(domain, prompt)
        return LlmResult(
            draft=draft,
            usage=usage,
            provider=self.provider_name,
            model=self.model_name,
        )
