"""Regression tests for SSE heartbeat survival, subscribe-before-catchup,
and P2 config validation hardening.
"""

import asyncio
import json
from types import SimpleNamespace

import httpx
import pytest

from app import main as main_module
from app.config import LlmMode, LlmProvider, Settings
from app.llm.replay import ReplayAdapter
from app.models import RunEvent
from packages.contracts.schemas import RunStatus


def _make_event(
    run_id: str, seq: int, event_type: str, status: str
) -> RunEvent:
    return RunEvent.model_validate(
        {
            "runId": run_id,
            "seq": seq,
            "type": event_type,
            "domain": "container_orchestration",
            "status": status,
            "message": f"event-{seq}",
            "turn": None,
            "dryRun": None,
            "createdAt": "2026-12-17T00:00:00Z",
        }
    )


class _QueueSubscription:
    def __init__(self, queue: asyncio.Queue[RunEvent | None]) -> None:
        self._queue = queue
        self.closed = False

    def __aiter__(self) -> "_QueueSubscription":
        return self

    async def __anext__(self) -> RunEvent:
        item = await self._queue.get()
        if item is None:
            raise StopAsyncIteration
        return item

    async def aclose(self) -> None:
        self.closed = True


class _TrackingPublisher:
    def __init__(self, call_log: list[str] | None = None) -> None:
        self.queue: asyncio.Queue[RunEvent | None] = asyncio.Queue()
        self.subscribed = asyncio.Event()
        self.subscription: _QueueSubscription | None = None
        self._call_log = call_log

    async def open_subscription(self, run_id: str) -> _QueueSubscription:
        if self._call_log is not None:
            self._call_log.append("open_subscription")
        self.subscription = _QueueSubscription(self.queue)
        self.subscribed.set()
        return self.subscription

    async def publish(self, event: RunEvent) -> None:
        await self.queue.put(event)


def test_sse_heartbeat_does_not_cancel_subscription(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(main_module, "SSE_HEARTBEAT_SECONDS", 0.05)

    run_id = "run_heartbeat_test"
    ev1 = _make_event(run_id, 1, "run.awaiting_approval", "awaiting_approval")
    ev2 = _make_event(run_id, 2, "approval.approved", "running")
    ev3 = _make_event(run_id, 3, "run.done", "done")

    class _Store:
        async def get_run(self, requested_id: str) -> SimpleNamespace | None:
            if requested_id != run_id:
                return None
            return SimpleNamespace(
                status=RunStatus.AWAITING_APPROVAL, events=[ev1]
            )

    publisher = _TrackingPublisher()
    app = main_module.create_app(
        Settings(),
        store=_Store(),
        publisher=publisher,
        llm=ReplayAdapter(),
        database=SimpleNamespace(),
    )

    async def _run() -> tuple[list[str], list[dict[str, object]]]:
        heartbeats: list[str] = []
        payloads: list[dict[str, object]] = []

        async def _producer() -> None:
            await asyncio.wait_for(publisher.subscribed.wait(), timeout=2.0)
            # Wait past at least two heartbeat intervals before approving.
            await asyncio.sleep(0.14)
            await publisher.publish(ev2)
            await publisher.publish(ev3)

        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://test"
            ) as client:
                producer = asyncio.create_task(_producer())
                try:
                    async with client.stream(
                        "GET", f"/api/v1/runs/{run_id}/events"
                    ) as response:
                        assert response.status_code == 200
                        async for line in response.aiter_lines():
                            if line == ": heartbeat":
                                heartbeats.append(line)
                            elif line.startswith("data: "):
                                payloads.append(json.loads(line[6:]))
                finally:
                    await producer

        return heartbeats, payloads

    heartbeats, payloads = asyncio.run(_run())
    assert len(heartbeats) >= 1
    assert [item["seq"] for item in payloads] == [1, 2, 3]
    assert [item["type"] for item in payloads] == [
        "run.awaiting_approval",
        "approval.approved",
        "run.done",
    ]
    assert publisher.subscription is not None
    assert publisher.subscription.closed is True


def test_sse_subscribes_before_catchup_and_deduplicates() -> None:
    run_id = "run_race_test"
    ev1 = _make_event(run_id, 1, "run.started", "running")
    ev2 = _make_event(run_id, 2, "run.done", "done")

    call_log: list[str] = []
    publisher = _TrackingPublisher(call_log=call_log)

    class _RaceStore:
        def __init__(self) -> None:
            self.calls = 0

        async def get_run(self, requested_id: str) -> SimpleNamespace | None:
            if requested_id != run_id:
                return None
            self.calls += 1
            if self.calls == 2:
                # Catch-up read happens AFTER open_subscription; emit a
                # duplicate seq=1 and a live terminal seq=2 during catch-up.
                call_log.append("get_run_catchup")
                await publisher.publish(ev1)
                await publisher.publish(ev2)
            return SimpleNamespace(status=RunStatus.RUNNING, events=[ev1])

    app = main_module.create_app(
        Settings(),
        store=_RaceStore(),
        publisher=publisher,
        llm=ReplayAdapter(),
        database=SimpleNamespace(),
    )

    async def _run() -> list[dict[str, object]]:
        payloads: list[dict[str, object]] = []
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://test"
            ) as client:
                async with client.stream(
                    "GET", f"/api/v1/runs/{run_id}/events"
                ) as response:
                    assert response.status_code == 200
                    async for line in response.aiter_lines():
                        if line.startswith("data: "):
                            payloads.append(json.loads(line[6:]))
        return payloads

    payloads = asyncio.run(_run())
    assert call_log == ["open_subscription", "get_run_catchup"]
    assert [item["seq"] for item in payloads] == [1, 2]
    assert publisher.subscription is not None
    assert publisher.subscription.closed is True


def test_config_blank_env_vars_fall_back_to_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LLM_MODE", "")
    monkeypatch.setenv("LLM_PROVIDER", "   ")
    monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "")
    monkeypatch.setenv("TOKEN_SPEND_CAP_PER_RUN", "")
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "")

    settings = Settings.from_env()
    assert settings.llm_mode is LlmMode.REPLAY
    assert settings.llm_provider is LlmProvider.OPENAI
    assert settings.llm_timeout_seconds == 60.0
    assert settings.token_spend_cap_per_run == 0
    assert "http://127.0.0.1:3000" in settings.cors_allow_origins


@pytest.mark.parametrize(
    ("approval_secret", "jwt_secret"),
    [
        ("", "valid-live-jwt-secret-32-chars!!"),
        ("too-short", "valid-live-jwt-secret-32-chars!!"),
        ("valid-live-approval-secret-32!!", ""),
        ("valid-live-approval-secret-32!!", "short-jwt"),
    ],
)
def test_config_live_mode_rejects_empty_or_short_secrets(
    approval_secret: str, jwt_secret: str
) -> None:
    settings = Settings(
        llm_mode=LlmMode.LIVE,
        llm_provider=LlmProvider.OPENAI,
        openai_api_key="sk-test-live-key",
        approval_signing_secret=approval_secret,
        auth_jwt_secret=jwt_secret,
        auth_allow_dev_tokens=False,
    )
    with pytest.raises(RuntimeError, match="requires a real"):
        settings.validate()


def test_config_rejects_invalid_numeric_bounds() -> None:
    with pytest.raises(RuntimeError, match="LLM_TIMEOUT_SECONDS"):
        Settings(llm_timeout_seconds=0).validate()
    with pytest.raises(RuntimeError, match="TOKEN_SPEND_CAP_PER_RUN"):
        Settings(token_spend_cap_per_run=-1).validate()
