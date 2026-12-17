"""Orchestrator entry point (Slice 2: runs, history, SSE, health).

- ``POST /api/v1/runs``               start a run (202, or wait=true)
- ``GET  /api/v1/runs``               run history from MongoDB
- ``GET  /api/v1/runs/{run_id}``      one run with turns and events
- ``GET  /api/v1/runs/{run_id}/events``  SSE stream of run events
- ``GET  /api/v1/runs/{id}/approval`` signed dry-run + verification
- ``POST /api/v1/runs/{id}/approve``  operator/admin only
- ``POST /api/v1/runs/{id}/reject``   operator/admin only
- ``POST /api/v1/auth/dev-token``     local demo tokens (opt-in)
- ``GET  /healthz`` / ``/health``     liveness
- ``GET  /readyz``  / ``/ready``      readiness (MongoDB + Redis ping)

``LLM_MODE=replay`` is the default. ``LLM_MODE=live`` without the
selected provider's credentials is a startup error (ADR 0001).
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from app.agents.supervisor import (
    ApprovalError,
    EventPublisher,
    RunStore,
    SupervisorRouter,
    UnroutablePromptError,
)
from app.auth import Role, issue_jwt, require_decider
from app.config import LlmMode, Settings
from app.db import Database
from app.llm.base import LlmAdapter
from app.llm.factory import build_llm_adapter
from app.logging_config import configure_logging
from app.models import (
    TERMINAL_EVENT_TYPES,
    ApprovalRequest,
    DevTokenRequest,
    RunEvent,
    StartRunRequest,
    StartRunResponse,
)
from app.telemetry import setup_telemetry
from packages.contracts.schemas import AgentDomain, RunStatus

__all__ = ["LlmMode", "Settings", "create_app", "app"]

logger = logging.getLogger(__name__)

SSE_HEARTBEAT_SECONDS = 15.0


def create_app(
    settings: Settings | None = None,
    *,
    store: RunStore | None = None,
    publisher: EventPublisher | None = None,
    llm: LlmAdapter | None = None,
    database: Database | None = None,
) -> FastAPI:
    resolved = settings if settings is not None else Settings.from_env()
    resolved.validate()
    configure_logging(resolved.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db = database if database is not None else Database(resolved)
        adapter = llm if llm is not None else build_llm_adapter(resolved)
        app.state.settings = resolved
        app.state.database = db
        app.state.store = store if store is not None else db
        app.state.publisher = publisher if publisher is not None else db
        app.state.llm = adapter
        app.state.supervisor = SupervisorRouter(
            store=app.state.store,
            publisher=app.state.publisher,
            llm=adapter,
            llm_mode=resolved.llm_mode.value,
            signing_secret=resolved.approval_signing_secret,
            token_spend_cap_per_run=resolved.token_spend_cap_per_run,
        )
        app.state.tasks = set()
        logger.info(
            "orchestrator started",
            extra={
                "fields": {
                    "llmMode": resolved.llm_mode.value,
                    "provider": adapter.provider_name,
                    "model": adapter.model_name,
                }
            },
        )
        try:
            yield
        finally:
            for task in list(app.state.tasks):
                task.cancel()
            for task in list(app.state.tasks):
                with suppress(asyncio.CancelledError):
                    await task
            await adapter.aclose()
            if database is None:
                await db.close()

    app = FastAPI(
        title="Signet Orchestrator",
        version="0.4.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_allow_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "Last-Event-ID", "Authorization", "X-Actor", "X-Role", "X-Signature"],
    )
    setup_telemetry(app, resolved)

    # -- Health -------------------------------------------------------------

    async def health_payload(request: Request) -> dict[str, object]:
        return {
            "status": "ok",
            "service": "orchestrator",
            "llmMode": resolved.llm_mode.value,
            "provider": resolved.active_provider_name,
            "model": resolved.active_model,
            "domains": [domain.value for domain in AgentDomain],
        }

    @app.get("/healthz")
    async def healthz(request: Request) -> dict[str, object]:
        return await health_payload(request)

    @app.get("/health")
    async def health(request: Request) -> dict[str, object]:
        return await health_payload(request)

    async def readiness(request: Request) -> JSONResponse:
        db: Database = request.app.state.database
        checks = {
            "mongodb": "ok" if await db.ping_mongodb() else "unreachable",
            "redis": "ok" if await db.ping_redis() else "unreachable",
        }
        ready_now = all(value == "ok" for value in checks.values())
        return JSONResponse(
            status_code=200 if ready_now else 503,
            content={
                "status": "ready" if ready_now else "not_ready",
                "service": "orchestrator",
                "checks": checks,
            },
        )

    @app.get("/readyz")
    async def readyz(request: Request) -> JSONResponse:
        return await readiness(request)

    @app.get("/ready")
    async def ready(request: Request) -> JSONResponse:
        return await readiness(request)

    # -- Runs ---------------------------------------------------------------

    @app.post("/api/v1/runs", status_code=202)
    async def start_run(
        payload: StartRunRequest, request: Request
    ) -> JSONResponse:
        supervisor: SupervisorRouter = request.app.state.supervisor
        try:
            run = await supervisor.start_run(
                prompt=payload.prompt,
                domain=payload.domain,
                requested_by=payload.requested_by,
            )
        except UnroutablePromptError as exc:
            raise HTTPException(
                status_code=422,
                detail={
                    "error": str(exc),
                    "domains": [domain.value for domain in AgentDomain],
                },
            ) from exc

        if payload.wait:
            turn = await supervisor.execute_run(run)
            body = StartRunResponse(
                run_id=run.run_id,
                domain=run.domain,
                status=run.status,
                turn=turn,
                dry_run=run.dry_run,
            )
            return JSONResponse(
                status_code=201, content=body.model_dump(by_alias=True, mode="json")
            )

        task = asyncio.create_task(supervisor.execute_run(run))
        request.app.state.tasks.add(task)
        task.add_done_callback(request.app.state.tasks.discard)
        body = StartRunResponse(
            run_id=run.run_id, domain=run.domain, status=run.status
        )
        return JSONResponse(
            status_code=202, content=body.model_dump(by_alias=True, mode="json")
        )

    @app.get("/api/v1/runs")
    async def list_runs(
        request: Request,
        domain: AgentDomain | None = None,
        status: RunStatus | None = None,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, object]:
        runs = await request.app.state.store.list_runs(
            domain=domain, status=status, limit=limit, offset=offset
        )
        return {
            "runs": [run.to_wire() for run in runs],
            "limit": limit,
            "offset": offset,
        }

    @app.get("/api/v1/runs/{run_id}")
    async def get_run(run_id: str, request: Request) -> dict[str, object]:
        run = await request.app.state.store.get_run(run_id)
        if run is None:
            raise HTTPException(status_code=404, detail="run not found")
        return run.to_wire()

    @app.get("/api/v1/runs/{run_id}/approval")
    async def get_approval(run_id: str, request: Request) -> dict[str, object]:
        run = await request.app.state.store.get_run(run_id)
        if run is None:
            raise HTTPException(status_code=404, detail="run not found")
        supervisor: SupervisorRouter = request.app.state.supervisor
        decision = await request.app.state.store.get_approval_decision(run_id)
        return {
            "runId": run.run_id,
            "domain": run.domain.value,
            "status": run.status.value,
            "dryRun": run.dry_run.model_dump(by_alias=True, mode="json")
            if run.dry_run
            else None,
            "signatureValid": supervisor.verify_run_signature(run),
            "decision": decision.to_wire() if decision else None,
        }

    async def _decide(
        run_id: str, payload: ApprovalRequest, request: Request, decision: str
    ) -> JSONResponse:
        actor = require_decider(request, resolved.auth_jwt_secret)
        run = await request.app.state.store.get_run(run_id)
        if run is None:
            raise HTTPException(status_code=404, detail="run not found")
        supervisor: SupervisorRouter = request.app.state.supervisor
        try:
            if decision == "approved":
                turn = await supervisor.approve_run(
                    run, actor=actor.name, role=actor.role.value, note=payload.note,
                    expected_digest=payload.expected_digest,
                )
            else:
                turn = await supervisor.reject_run(
                    run, actor=actor.name, role=actor.role.value, note=payload.note,
                    expected_digest=payload.expected_digest,
                )
        except ApprovalError as exc:
            raise HTTPException(
                status_code=exc.status_code, detail=str(exc)
            ) from exc
        return JSONResponse(
            status_code=200,
            content={
                "runId": run.run_id,
                "domain": run.domain.value,
                "status": run.status.value,
                "decision": run.approval.to_wire() if run.approval else None,
                "turn": turn.model_dump(by_alias=True, mode="json"),
                "dryRun": run.dry_run.model_dump(by_alias=True, mode="json")
                if run.dry_run
                else None,
            },
        )

    @app.post("/api/v1/runs/{run_id}/approve")
    async def approve_run(
        run_id: str, payload: ApprovalRequest, request: Request
    ) -> JSONResponse:
        return await _decide(run_id, payload, request, "approved")

    @app.post("/api/v1/runs/{run_id}/reject")
    async def reject_run(
        run_id: str, payload: ApprovalRequest, request: Request
    ) -> JSONResponse:
        return await _decide(run_id, payload, request, "rejected")

    @app.post("/api/v1/auth/dev-token")
    async def dev_token(payload: DevTokenRequest) -> dict[str, object]:
        if not resolved.auth_allow_dev_tokens:
            raise HTTPException(
                status_code=403,
                detail="dev tokens disabled; set AUTH_ALLOW_DEV_TOKENS=true for local demos",
            )
        token = issue_jwt(
            payload.actor, Role(payload.role), resolved.auth_jwt_secret
        )
        return {
            "token": token,
            "actor": payload.actor,
            "role": payload.role,
            "tokenType": "Bearer",
            "expiresInSeconds": 3600,
        }

    @app.get("/api/v1/runs/{run_id}/events")
    async def stream_run_events(
        run_id: str,
        request: Request,
        after_seq: int = Query(default=0, ge=0, alias="afterSeq"),
    ) -> StreamingResponse:
        run = await request.app.state.store.get_run(run_id)
        if run is None:
            raise HTTPException(status_code=404, detail="run not found")
        last_event_id = request.headers.get("last-event-id")
        if last_event_id and last_event_id.isdigit():
            after_seq = max(after_seq, int(last_event_id))

        async def event_stream() -> AsyncIterator[str]:
            last_seq = after_seq
            # Catch-up from the persisted record first.
            current = await request.app.state.store.get_run(run_id)
            if current is None:
                return
            for event in current.events:
                if event.seq > last_seq:
                    last_seq = event.seq
                    yield _sse_frame(event)
                    if event.type in TERMINAL_EVENT_TYPES:
                        return
            if current.status in (RunStatus.DONE, RunStatus.FAILED):
                return
            # awaiting_approval keeps the stream open: the approval
            # decision arrives live on this connection.
            # Then live events from Redis until the run settles.
            subscription = request.app.state.publisher.subscribe(run_id)
            iterator = subscription.__aiter__()
            while True:
                if await request.is_disconnected():
                    return
                try:
                    event = await asyncio.wait_for(
                        iterator.__anext__(), timeout=SSE_HEARTBEAT_SECONDS
                    )
                except TimeoutError:
                    yield ": heartbeat\n\n"
                    continue
                except StopAsyncIteration:
                    return
                if event.seq <= last_seq:
                    continue
                last_seq = event.seq
                yield _sse_frame(event)
                if event.type in TERMINAL_EVENT_TYPES:
                    return

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    return app


def _sse_frame(event: RunEvent) -> str:
    return (
        f"id: {event.seq}\n"
        f"event: {event.type.value}\n"
        f"data: {json.dumps(event.to_wire())}\n\n"
    )


app = create_app()
