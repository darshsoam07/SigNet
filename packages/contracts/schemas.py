"""Shared contracts for the Signet.

This module and ``schemas.ts`` in the same directory define identical
contracts for the orchestrator (Python) and the web app (TypeScript).
Any change here must be mirrored in ``schemas.ts`` in the same commit;
``scripts/check_contract_parity.py`` fails when the two drift apart.

Wire format is camelCase (``runId``, ``proposedActions``,
``requiresApproval``) so a turn serialises byte-for-byte the same shape
the TypeScript ``AgentTurn`` interface describes. Python attributes are
snake_case and bound to the wire names through aliases.
"""

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AgentDomain(StrEnum):
    """The eight specialist agent domains. Wire values are snake_case."""

    CI_CD = "ci_cd"
    CLOUD_INFRA = "cloud_infra"
    CODE_ANALYSIS = "code_analysis"
    SECURITY_SCANNING = "security_scanning"
    CONTAINER_ORCHESTRATION = "container_orchestration"
    PERFORMANCE_MONITORING = "performance_monitoring"
    LOAD_TESTING = "load_testing"
    INCIDENT_RESPONSE = "incident_response"


class RunStatus(StrEnum):
    """Lifecycle of one agent run.

    ``awaiting_approval`` is the human gate: a run that proposes mutating
    actions parks there until a person approves or rejects them. No run
    moves from ``awaiting_approval`` to ``done`` on its own.
    """

    QUEUED = "queued"
    RUNNING = "running"
    AWAITING_APPROVAL = "awaiting_approval"
    DONE = "done"
    FAILED = "failed"


class ProposedAction(BaseModel):
    """One action an agent proposes for a run.

    Actions are proposals, never executions: ``requires_approval`` marks
    the ones a human must approve before anything is applied.
    """

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    requires_approval: bool = Field(alias="requiresApproval")

    @field_validator("id", "title", "description")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be blank")
        return value


class AgentTurn(BaseModel):
    """One turn of agent output for a run.

    Which specialist spoke, where the run stands, a human-readable
    summary, and the actions it proposes.
    """

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    run_id: str = Field(alias="runId", min_length=1)
    domain: AgentDomain
    status: RunStatus
    summary: str = Field(min_length=1)
    proposed_actions: list[ProposedAction] = Field(alias="proposedActions")

    @field_validator("run_id", "summary")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be blank")
        return value
