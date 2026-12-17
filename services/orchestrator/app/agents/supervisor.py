"""Typed supervisor router.

The supervisor owns the run lifecycle: classify (or accept) the domain,
persist the run as ``queued``, move it to ``running``, delegate to the
read-only specialist through the LLM adapter, validate the resulting
``AgentTurn``, record token spend, and publish every state change as a
run event to Redis. A run with proposed actions generates an HMAC-SHA256 signed dry-run
diff and parks in ``awaiting_approval`` (policy gate, Slice 4).
Execution resumes only after an operator/admin approves the exact
signed diff; rejection cancels the run. Approved actions are executed
by the simulated executor and recorded in ``tool_invocations`` — no
real PR, scaling or infrastructure mutation is performed by this
service, in any mode.
"""

import logging
import uuid
from collections.abc import AsyncIterator
from typing import Protocol

from opentelemetry import trace

from app.agents.specialists import SPECIALISTS
from app.llm.base import LlmAdapter, LlmError
from app.logging_config import scrub_text
from app.models import (
    ApprovalDecision,
    RunEvent,
    RunEventType,
    RunRecord,
    new_run_id,
    utcnow,
)
from app.policy import build_dry_run, verify_dry_run
from packages.contracts.schemas import AgentDomain, AgentTurn, RunStatus

logger = logging.getLogger(__name__)
tracer = trace.get_tracer("signet-orchestrator.supervisor")


class UnroutablePromptError(ValueError):
    """No domain was given and the prompt matches no specialist."""


class RunStore(Protocol):
    async def create_run(self, run: RunRecord) -> None: ...

    async def update_run(self, run: RunRecord) -> None: ...

    async def get_run(self, run_id: str) -> RunRecord | None: ...

    async def list_runs(
        self,
        *,
        domain: AgentDomain | None = None,
        status: RunStatus | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[RunRecord]: ...

    async def record_approval_decision(
        self, decision: ApprovalDecision
    ) -> None: ...

    async def get_approval_decision(
        self, run_id: str
    ) -> ApprovalDecision | None: ...

    async def record_tool_invocation(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        tool_name: str,
        action_id: str,
        status: str,
    ) -> None: ...

    async def record_token_spend(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        provider: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
    ) -> None: ...


class ApprovalError(RuntimeError):
    """Approval state conflict (not awaiting, already decided, tampered)."""

    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.status_code = status_code


class EventPublisher(Protocol):
    async def publish(self, event: RunEvent) -> None: ...

    def subscribe(self, run_id: str) -> AsyncIterator[RunEvent]: ...


def classify_prompt(prompt: str) -> AgentDomain:
    """Deterministic keyword routing; explicit domain always wins."""
    lowered = prompt.lower()
    best_domain: AgentDomain | None = None
    best_score = 0
    for domain, specialist in SPECIALISTS.items():
        score = sum(
            1 for keyword in specialist.routing_keywords if keyword in lowered
        )
        if score > best_score:
            best_domain, best_score = domain, score
    if best_domain is None:
        raise UnroutablePromptError(
            "could not route prompt to a specialist domain; "
            "pass an explicit domain"
        )
    return best_domain


class SupervisorRouter:
    def __init__(
        self,
        *,
        store: RunStore,
        publisher: EventPublisher,
        llm: LlmAdapter,
        llm_mode: str,
        signing_secret: str = "dev-only-approval-signing-secret-change-me",
        token_spend_cap_per_run: int = 0,
    ) -> None:
        self._store = store
        self._publisher = publisher
        self._llm = llm
        self._llm_mode = llm_mode
        self._signing_secret = signing_secret
        self._token_spend_cap = token_spend_cap_per_run

    async def start_run(
        self,
        *,
        prompt: str,
        domain: AgentDomain | None = None,
        requested_by: str = "operator",
    ) -> RunRecord:
        """Create and persist a queued run without executing it."""
        resolved_domain = domain if domain is not None else classify_prompt(prompt)
        # Secrets pasted into a prompt are scrubbed before persistence:
        # MongoDB, events and the LLM only ever see the redacted text.
        prompt = scrub_text(prompt)
        run = RunRecord(
            run_id=new_run_id(),
            domain=resolved_domain,
            status=RunStatus.QUEUED,
            prompt=prompt,
            requested_by=requested_by,
            llm_mode=self._llm_mode,
            provider=self._llm.provider_name,
            model=self._llm.model_name,
        )
        await self._store.create_run(run)
        await self._emit(
            run,
            RunEventType.RUN_QUEUED,
            f"Run queued for {SPECIALISTS[resolved_domain].name}.",
        )
        logger.info(
            "run queued",
            extra={
                "fields": {
                    "runId": run.run_id,
                    "domain": resolved_domain.value,
                    "requestedBy": requested_by,
                }
            },
        )
        return run

    async def execute_run(self, run: RunRecord) -> AgentTurn:
        """Delegate a queued run to its specialist and settle its status."""
        specialist = SPECIALISTS[run.domain]
        with tracer.start_as_current_span("supervisor.execute_run") as span:
            span.set_attribute("run.id", run.run_id)
            span.set_attribute("agent.domain", run.domain.value)
            span.set_attribute("llm.provider", self._llm.provider_name)
            span.set_attribute("llm.model", self._llm.model_name)

            run.status = RunStatus.RUNNING
            run.updated_at = utcnow()
            await self._store.update_run(run)
            await self._emit(
                run,
                RunEventType.RUN_STARTED,
                f"{specialist.name} started (read-only).",
            )

            try:
                with tracer.start_as_current_span("llm.complete_turn"):
                    result = await self._llm.complete_turn(
                        domain=run.domain,
                        system_prompt=specialist.system_prompt,
                        prompt=run.prompt,
                    )
            except LlmError as exc:
                return await self._fail_run(run, str(exc))
            except Exception as exc:  # provider transport, timeouts, ...
                return await self._fail_run(run, f"specialist call failed: {exc}")

            await self._store.record_token_spend(
                run_id=run.run_id,
                domain=run.domain,
                provider=result.provider,
                model=result.model,
                input_tokens=result.usage.input_tokens,
                output_tokens=result.usage.output_tokens,
            )

            if (
                self._token_spend_cap > 0
                and result.usage.total_tokens > self._token_spend_cap
            ):
                return await self._fail_run(
                    run,
                    f"token spend cap exceeded: {result.usage.total_tokens} "
                    f"> {self._token_spend_cap} tokens for this run",
                )

            # Read-only by default, enforced here rather than trusted
            # from the model: every proposed action needs approval.
            actions = [
                action.model_copy(update={"requires_approval": True})
                for action in result.draft.proposed_actions
            ]
            status = (
                RunStatus.AWAITING_APPROVAL if actions else RunStatus.DONE
            )
            turn = AgentTurn(
                run_id=run.run_id,
                domain=run.domain,
                status=status,
                summary=result.draft.summary,
                proposed_actions=actions,
            )
            # Policy gate: sign the dry-run diff before halting.
            if actions:
                run.dry_run = build_dry_run(
                    run_id=run.run_id,
                    domain=run.domain,
                    actions=actions,
                    signing_secret=self._signing_secret,
                )
            run.turns.append(turn)
            run.status = status
            run.updated_at = utcnow()
            await self._store.update_run(run)
            await self._emit(
                run,
                RunEventType.AGENT_TURN,
                turn.summary,
                turn=turn,
            )
            await self._emit(
                run,
                RunEventType.RUN_AWAITING_APPROVAL
                if status is RunStatus.AWAITING_APPROVAL
                else RunEventType.RUN_DONE,
                (
                    "Mutating actions halted by policy gate. Signed dry-run "
                    f"diff {run.dry_run.digest[:16]}… awaits human approval."
                    if status is RunStatus.AWAITING_APPROVAL and run.dry_run
                    else "Run complete with no proposed actions."
                ),
                turn=turn,
                include_dry_run=status is RunStatus.AWAITING_APPROVAL,
            )
            logger.info(
                "run settled",
                extra={
                    "fields": {
                        "runId": run.run_id,
                        "domain": run.domain.value,
                        "status": status.value,
                        "proposedActions": len(actions),
                        "totalTokens": result.usage.total_tokens,
                    }
                },
            )
            return turn

    def verify_run_signature(self, run: RunRecord) -> bool:
        return bool(
            run.dry_run and verify_dry_run(run.dry_run, self._signing_secret)
        )

    async def _decide(
        self,
        run: RunRecord,
        *,
        decision: str,
        actor: str,
        role: str,
        note: str,
        expected_digest: str | None = None,
    ) -> ApprovalDecision:
        if run.status is not RunStatus.AWAITING_APPROVAL or run.dry_run is None:
            raise ApprovalError(
                f"run {run.run_id} is not awaiting approval "
                f"(status={run.status.value})"
            )
        existing = await self._store.get_approval_decision(run.run_id)
        if existing is not None:
            raise ApprovalError(
                f"run {run.run_id} already decided by {existing.decided_by} "
                f"({existing.decision}); decisions are immutable"
            )
        if (
            expected_digest is not None
            and expected_digest != run.dry_run.digest
        ):
            raise ApprovalError(
                "expectedDigest does not match the signed dry-run diff; "
                "refusing to decide on a diff that was not reviewed",
                status_code=409,
            )
        signature_valid = self.verify_run_signature(run)
        if not signature_valid:
            raise ApprovalError(
                "dry-run diff signature verification failed; "
                "refusing to act on a tampered diff",
                status_code=409,
            )
        record = ApprovalDecision(
            decision_id=f"dec_{uuid.uuid4().hex[:16]}",
            run_id=run.run_id,
            domain=run.domain,
            decision=decision,
            decided_by=actor,
            role=role,
            note=note,
            dry_run_digest=run.dry_run.digest,
            signature_valid=signature_valid,
        )
        # Insert first: the unique runId index makes concurrent
        # decisions fail here instead of double-executing.
        await self._store.record_approval_decision(record)
        run.approval = record
        return record

    async def approve_run(
        self,
        run: RunRecord,
        *,
        actor: str,
        role: str,
        note: str = "",
        expected_digest: str | None = None,
    ) -> AgentTurn:
        """Verify, record the immutable decision, resume execution."""
        await self._decide(
            run,
            decision="approved",
            actor=actor,
            role=role,
            note=note,
            expected_digest=expected_digest,
        )
        assert run.dry_run is not None
        run.status = RunStatus.RUNNING
        run.updated_at = utcnow()
        await self._store.update_run(run)
        await self._emit(
            run,
            RunEventType.APPROVAL_APPROVED,
            f"Approved by {actor} ({role}). Signature verified; "
            "resuming execution.",
            include_dry_run=True,
        )
        executed: list[str] = []
        for dry_action in run.dry_run.actions:
            await self._store.record_tool_invocation(
                run_id=run.run_id,
                domain=run.domain,
                tool_name=f"executor.{dry_action.kind.value}",
                action_id=dry_action.action_id,
                status="executed_simulated",
            )
            executed.append(dry_action.title)
        turn = AgentTurn(
            run_id=run.run_id,
            domain=run.domain,
            status=RunStatus.DONE,
            summary=(
                f"Approved by {actor} and executed (simulated executor; "
                "no real mutation performed): " + "; ".join(executed)
            ),
            proposed_actions=[],
        )
        run.turns.append(turn)
        run.status = RunStatus.DONE
        run.updated_at = utcnow()
        await self._store.update_run(run)
        await self._emit(run, RunEventType.AGENT_TURN, turn.summary, turn=turn)
        await self._emit(
            run,
            RunEventType.RUN_DONE,
            "Approved actions executed (simulated). Run complete.",
            turn=turn,
        )
        logger.info(
            "run approved and executed",
            extra={
                "fields": {
                    "runId": run.run_id,
                    "actor": actor,
                    "role": role,
                    "actions": len(executed),
                }
            },
        )
        return turn

    async def reject_run(
        self,
        run: RunRecord,
        *,
        actor: str,
        role: str,
        note: str = "",
        expected_digest: str | None = None,
    ) -> AgentTurn:
        """Verify, record the immutable decision, cancel execution."""
        await self._decide(
            run,
            decision="rejected",
            actor=actor,
            role=role,
            note=note,
            expected_digest=expected_digest,
        )
        reason = f" Reason: {note}" if note else ""
        turn = AgentTurn(
            run_id=run.run_id,
            domain=run.domain,
            status=RunStatus.FAILED,
            summary=(
                f"Rejected by {actor} ({role}). Execution cancelled; "
                f"no actions were applied.{reason}"
            ),
            proposed_actions=[],
        )
        run.turns.append(turn)
        run.status = RunStatus.FAILED
        run.updated_at = utcnow()
        await self._store.update_run(run)
        await self._emit(
            run,
            RunEventType.APPROVAL_REJECTED,
            turn.summary,
            turn=turn,
            include_dry_run=True,
        )
        await self._emit(run, RunEventType.RUN_FAILED, turn.summary, turn=turn)
        logger.info(
            "run rejected",
            extra={"fields": {"runId": run.run_id, "actor": actor, "role": role}},
        )
        return turn

    async def run_to_completion(
        self,
        *,
        prompt: str,
        domain: AgentDomain | None = None,
        requested_by: str = "operator",
    ) -> tuple[RunRecord, AgentTurn]:
        run = await self.start_run(
            prompt=prompt, domain=domain, requested_by=requested_by
        )
        turn = await self.execute_run(run)
        return run, turn

    async def _fail_run(self, run: RunRecord, message: str) -> AgentTurn:
        safe_message = scrub_text(message)
        turn = AgentTurn(
            run_id=run.run_id,
            domain=run.domain,
            status=RunStatus.FAILED,
            summary=f"Run failed: {safe_message}",
            proposed_actions=[],
        )
        run.turns.append(turn)
        run.status = RunStatus.FAILED
        run.updated_at = utcnow()
        await self._store.update_run(run)
        await self._emit(run, RunEventType.RUN_FAILED, turn.summary, turn=turn)
        logger.error(
            "run failed",
            extra={"fields": {"runId": run.run_id, "error": safe_message}},
        )
        return turn

    async def _emit(
        self,
        run: RunRecord,
        event_type: RunEventType,
        message: str,
        turn: AgentTurn | None = None,
        include_dry_run: bool = False,
    ) -> RunEvent:
        event = RunEvent(
            run_id=run.run_id,
            seq=len(run.events) + 1,
            type=event_type,
            domain=run.domain,
            status=run.status,
            message=message,
            turn=turn,
            dry_run=run.dry_run if include_dry_run else None,
        )
        run.events.append(event)
        run.updated_at = utcnow()
        await self._store.update_run(run)
        await self._publisher.publish(event)
        return event
