"""The provider-agnostic LLM interface.

Every adapter — replay fixtures, OpenAI, Anthropic, local
OpenAI-compatible — implements :class:`LlmAdapter` and returns a
validated :class:`LlmTurnDraft` plus token usage. The supervisor never
sees provider wire formats.
"""

import json
from abc import ABC, abstractmethod
from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.logging_config import scrub_text
from packages.contracts.schemas import AgentDomain, ProposedAction


class LlmError(RuntimeError):
    """A provider call failed or returned unusable output.

    Messages are scrubbed at construction so credentials embedded in a
    provider error body cannot leak into logs or run records.
    """

    def __init__(self, message: str) -> None:
        super().__init__(scrub_text(message))


@dataclass(frozen=True)
class TokenUsage:
    input_tokens: int = 0
    output_tokens: int = 0

    @property
    def total_tokens(self) -> int:
        return self.input_tokens + self.output_tokens

    def __add__(self, other: "TokenUsage") -> "TokenUsage":
        return TokenUsage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
        )


class LlmTurnDraft(BaseModel):
    """What a specialist must produce. The supervisor wraps this into a
    validated ``AgentTurn`` (assigning runId, domain and status)."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    summary: str = Field(min_length=1)
    proposed_actions: list[ProposedAction] = Field(
        alias="proposedActions", default_factory=list
    )


@dataclass(frozen=True)
class LlmResult:
    draft: LlmTurnDraft
    usage: TokenUsage
    provider: str
    model: str


TURN_JSON_INSTRUCTION = (
    "Respond with a single JSON object and nothing else, in exactly this "
    'shape: {"summary": "<what you found and recommend>", '
    '"proposedActions": [{"id": "<stable-id>", "title": "<imperative>", '
    '"description": "<what it does and why>", "requiresApproval": true}]}. '
    "You are read-only: you never execute actions, you only propose them. "
    "Every proposed action requires human approval."
)


def parse_turn_draft(raw_text: str) -> LlmTurnDraft:
    """Parse and validate a model's JSON turn, tolerating code fences."""
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        lines = lines[1:-1] if len(lines) > 2 and lines[-1].strip() == "```" else lines[1:]
        text = "\n".join(lines).strip()
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise LlmError(f"model did not return valid JSON: {exc}") from exc
    try:
        return LlmTurnDraft.model_validate(payload)
    except ValidationError as exc:
        raise LlmError(f"model turn failed validation: {exc}") from exc


class LlmAdapter(ABC):
    provider_name: str = "unknown"
    model_name: str = "unknown"

    @abstractmethod
    async def complete_turn(
        self, *, domain: AgentDomain, system_prompt: str, prompt: str
    ) -> LlmResult:
        """Produce one specialist turn draft for ``prompt``."""

    async def aclose(self) -> None:
        return None
