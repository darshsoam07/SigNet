"""Internal orchestrator models.

These are service-internal shapes (run records, events, API payloads).
The shared cross-language contracts in ``packages/contracts`` are
unchanged; ``AgentTurn`` from there is embedded verbatim in run records
and events.
"""

import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from packages.contracts.schemas import AgentDomain, AgentTurn, RunStatus


def utcnow() -> datetime:
    return datetime.now(UTC)


def new_run_id() -> str:
    return f"run_{uuid.uuid4().hex[:16]}"


class StartRunRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    prompt: str = Field(min_length=1, max_length=8000)
    # Omit to let the supervisor classify the prompt into a domain.
    domain: AgentDomain | None = None
    requested_by: str = Field(default="operator", alias="requestedBy", min_length=1)
    # True waits for the run to reach its Slice 2 resting state
    # (done / awaiting_approval / failed) before responding.
    wait: bool = False

    @field_validator("prompt", "requested_by")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be blank")
        return value.strip()


class StartRunResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    run_id: str = Field(alias="runId")
    domain: AgentDomain
    status: RunStatus
    turn: AgentTurn | None = None
    dry_run: "DryRunDiff | None" = Field(default=None, alias="dryRun")


class MutationKind(StrEnum):
    PULL_REQUEST = "pull_request"
    WORKLOAD_SCALING = "workload_scaling"
    INFRASTRUCTURE_CHANGE = "infrastructure_change"
    CODE_CHANGE = "code_change"
    SECURITY_CHANGE = "security_change"
    CONFIGURATION_CHANGE = "configuration_change"
    PROPOSED_CHANGE = "proposed_change"


class DryRunAction(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    action_id: str = Field(alias="actionId")
    kind: MutationKind
    title: str
    description: str
    changes: list[str]


class DryRunDiff(BaseModel):
    """HMAC-SHA256 signed dry-run diff: exactly what approval authorises.

    ``digest`` is the SHA-256 of the canonical payload; ``signature`` is
    HMAC-SHA256 over that payload with the server signing secret. Any
    tampering with the diff after generation fails verification.
    """

    model_config = ConfigDict(populate_by_name=True)

    run_id: str = Field(alias="runId")
    domain: AgentDomain
    actions: list[DryRunAction]
    diff_text: str = Field(alias="diffText")
    digest: str
    signature: str
    algorithm: str = "HMAC-SHA256"
    generated_at: datetime = Field(alias="generatedAt", default_factory=utcnow)


class ApprovalDecision(BaseModel):
    """Immutable approval record (collection ``approval_decisions``).

    Insert-only: one decision per run, enforced by a unique index.
    """

    model_config = ConfigDict(populate_by_name=True)

    decision_id: str = Field(alias="decisionId")
    run_id: str = Field(alias="runId")
    domain: AgentDomain
    decision: str  # "approved" | "rejected"
    decided_by: str = Field(alias="decidedBy")
    role: str
    note: str = ""
    dry_run_digest: str = Field(alias="dryRunDigest")
    signature_valid: bool = Field(alias="signatureValid")
    created_at: datetime = Field(alias="createdAt", default_factory=utcnow)

    def to_document(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="python")

    def to_wire(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="json")

    @classmethod
    def from_document(cls, document: dict[str, Any]) -> "ApprovalDecision":
        cleaned = {k: v for k, v in document.items() if k != "_id"}
        return cls.model_validate(cleaned)


class ApprovalRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    note: str = Field(default="", max_length=2000)
    # Optional client-side pin: the SHA-256 digest the decider reviewed.
    # If supplied and it differs from the stored signed diff, the
    # decision is refused (409) — what was reviewed is what executes.
    expected_digest: str | None = Field(
        default=None, alias="expectedDigest", max_length=128
    )


class DevTokenRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    actor: str = Field(min_length=1, max_length=120)
    role: str = Field(pattern="^(viewer|operator|admin)$")


class RunEventType(StrEnum):
    RUN_QUEUED = "run.queued"
    RUN_STARTED = "run.started"
    AGENT_TURN = "agent.turn"
    RUN_AWAITING_APPROVAL = "run.awaiting_approval"
    APPROVAL_APPROVED = "approval.approved"
    APPROVAL_REJECTED = "approval.rejected"
    RUN_DONE = "run.done"
    RUN_FAILED = "run.failed"


# awaiting_approval is a halt, not a terminal state: the SSE stream
# stays open so the approval decision arrives live.
TERMINAL_EVENT_TYPES = frozenset(
    {
        RunEventType.RUN_DONE,
        RunEventType.RUN_FAILED,
    }
)


class RunEvent(BaseModel):
    """One entry in a run's event log: persisted in MongoDB, published to
    Redis, and streamed to clients over SSE."""

    model_config = ConfigDict(populate_by_name=True)

    run_id: str = Field(alias="runId")
    seq: int
    type: RunEventType
    domain: AgentDomain
    status: RunStatus
    message: str
    turn: AgentTurn | None = None
    dry_run: DryRunDiff | None = Field(default=None, alias="dryRun")
    created_at: datetime = Field(alias="createdAt", default_factory=utcnow)

    def to_document(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="python")

    def to_wire(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="json")


class RunRecord(BaseModel):
    """The persisted run document (collection ``runs``)."""

    model_config = ConfigDict(populate_by_name=True)

    run_id: str = Field(alias="runId")
    domain: AgentDomain
    status: RunStatus
    prompt: str
    requested_by: str = Field(alias="requestedBy")
    llm_mode: str = Field(alias="llmMode")
    provider: str
    model: str
    turns: list[AgentTurn] = Field(default_factory=list)
    dry_run: DryRunDiff | None = Field(default=None, alias="dryRun")
    approval: ApprovalDecision | None = None
    events: list[RunEvent] = Field(default_factory=list)
    created_at: datetime = Field(alias="createdAt", default_factory=utcnow)
    updated_at: datetime = Field(alias="updatedAt", default_factory=utcnow)

    def to_document(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="python")

    def to_wire(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="json")

    @classmethod
    def from_document(cls, document: dict[str, Any]) -> "RunRecord":
        cleaned = {key: value for key, value in document.items() if key != "_id"}
        return cls.model_validate(cleaned)


StartRunResponse.model_rebuild()
