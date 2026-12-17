"""In-memory fakes for the RunStore / EventPublisher protocols.

They implement the same interfaces as app.db.Database so supervisor and
API tests run without MongoDB or Redis.
"""

import asyncio
import copy
from collections.abc import AsyncIterator

from app.models import ApprovalDecision, RunEvent, RunRecord
from packages.contracts.schemas import AgentDomain, RunStatus


class FakeStore:
    def __init__(self) -> None:
        self.runs: dict[str, RunRecord] = {}
        self.token_spend: list[dict[str, object]] = []
        self.approval_decisions: dict[str, ApprovalDecision] = {}
        self.tool_invocations: list[dict[str, object]] = []

    async def create_run(self, run: RunRecord) -> None:
        self.runs[run.run_id] = copy.deepcopy(run)

    async def update_run(self, run: RunRecord) -> None:
        self.runs[run.run_id] = copy.deepcopy(run)

    async def get_run(self, run_id: str) -> RunRecord | None:
        run = self.runs.get(run_id)
        return copy.deepcopy(run) if run else None

    async def list_runs(
        self,
        *,
        domain: AgentDomain | None = None,
        status: RunStatus | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[RunRecord]:
        runs = sorted(
            self.runs.values(), key=lambda run: run.created_at, reverse=True
        )
        if domain is not None:
            runs = [run for run in runs if run.domain is domain]
        if status is not None:
            runs = [run for run in runs if run.status is status]
        return copy.deepcopy(runs[offset : offset + limit])

    async def record_approval_decision(
        self, decision: ApprovalDecision
    ) -> None:
        if decision.run_id in self.approval_decisions:
            raise ValueError("duplicate approval decision for run")
        self.approval_decisions[decision.run_id] = copy.deepcopy(decision)

    async def get_approval_decision(
        self, run_id: str
    ) -> ApprovalDecision | None:
        decision = self.approval_decisions.get(run_id)
        return copy.deepcopy(decision) if decision else None

    async def record_tool_invocation(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        tool_name: str,
        action_id: str,
        status: str,
    ) -> None:
        self.tool_invocations.append(
            {
                "runId": run_id,
                "domain": domain.value,
                "toolName": tool_name,
                "actionId": action_id,
                "status": status,
            }
        )

    async def record_token_spend(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        provider: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
    ) -> None:
        self.token_spend.append(
            {
                "runId": run_id,
                "domain": domain.value,
                "provider": provider,
                "model": model,
                "inputTokens": input_tokens,
                "outputTokens": output_tokens,
                "totalTokens": input_tokens + output_tokens,
            }
        )


class FakePublisher:
    def __init__(self) -> None:
        self.published: list[RunEvent] = []
        self._queues: dict[str, list[asyncio.Queue[RunEvent]]] = {}

    async def publish(self, event: RunEvent) -> None:
        self.published.append(event)
        for queue in self._queues.get(event.run_id, []):
            queue.put_nowait(event)

    async def subscribe(self, run_id: str) -> AsyncIterator[RunEvent]:
        queue: asyncio.Queue[RunEvent] = asyncio.Queue()
        self._queues.setdefault(run_id, []).append(queue)
        try:
            while True:
                yield await queue.get()
        finally:
            self._queues[run_id].remove(queue)
