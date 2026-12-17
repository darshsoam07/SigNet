"""Slice 5 QA suite (LLM_MODE=replay): the six release gates.

1. Contract parity between packages/contracts/schemas.ts and .py
2. MongoDB index + seed idempotency
3. SSE streaming frames, ordering and approval continuation
4. Secret redaction in structured logs
5. RBAC enforcement on approval endpoints
6. Tampered-diff rejection
"""

import asyncio
import json
import subprocess
import sys
from pathlib import Path

import fakeredis.aioredis
import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

from app.config import Settings
from app.db import Database, init_indexes_and_seed
from app.llm.replay import ReplayAdapter
from app.logging_config import scrub, scrub_text
from app.main import create_app
from fakes import FakePublisher, FakeStore
from packages.contracts.schemas import AgentDomain, RunStatus
from test_api import FakeDatabase

REPO_ROOT = Path(__file__).resolve().parents[3]
SECRET = "qa-approval-signing-secret"
AUTH_SECRET = "qa-auth-jwt-secret"


def make_client() -> tuple[TestClient, FakeStore]:
    store, publisher = FakeStore(), FakePublisher()
    app = create_app(
        Settings(
            approval_signing_secret=SECRET,
            auth_jwt_secret=AUTH_SECRET,
            auth_allow_dev_tokens=True,
        ),
        store=store,
        publisher=publisher,
        llm=ReplayAdapter(),
        database=FakeDatabase(),
    )
    return TestClient(app), store


def blocked_run(client: TestClient) -> str:
    response = client.post(
        "/api/v1/runs",
        json={
            "prompt": "kubernetes pod crashloop, raise memory limits",
            "domain": "container_orchestration",
            "wait": True,
        },
    )
    assert response.status_code == 201
    assert response.json()["status"] == "awaiting_approval"
    return response.json()["runId"]


def token(client: TestClient, role: str, actor: str = "qa") -> str:
    response = client.post(
        "/api/v1/auth/dev-token", json={"actor": actor, "role": role}
    )
    assert response.status_code == 200
    return response.json()["token"]


# 1. Contract parity -------------------------------------------------------

def test_contract_parity_script_passes() -> None:
    result = subprocess.run(
        [sys.executable, "scripts/check_contract_parity.py"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_contract_domains_and_statuses_match_typescript() -> None:
    ts_source = (REPO_ROOT / "packages/contracts/schemas.ts").read_text()
    for domain in AgentDomain:
        assert f'"{domain.value}"' in ts_source
    for status in RunStatus:
        assert f'"{status.value}"' in ts_source
    assert len(list(AgentDomain)) == 8


# 2. MongoDB index idempotency ----------------------------------------------

def test_index_init_and_seed_are_idempotent() -> None:
    async def scenario() -> None:
        database = Database(
            Settings(),
            mongo_client=AsyncMongoMockClient(),
            redis_client=fakeredis.aioredis.FakeRedis(decode_responses=True),
        )
        await init_indexes_and_seed(database)
        await init_indexes_and_seed(database)
        await init_indexes_and_seed(database)

        specialists = await database.db.specialist_agents.count_documents({})
        assert specialists == 8

        for collection in (
            "runs",
            "tool_invocations",
            "token_spend",
            "approval_decisions",
        ):
            indexes = await database.db[collection].index_information()
            assert len(indexes) >= 3, collection
        approval_indexes = await database.db.approval_decisions.index_information()
        unique = [
            name for name, spec in approval_indexes.items() if spec.get("unique")
        ]
        assert len(unique) == 2  # decisionId + runId

    asyncio.run(scenario())


# 3. SSE streaming ------------------------------------------------------------

def test_sse_stream_frames_ordered_through_approval() -> None:
    client, _ = make_client()
    with client:
        run_id = blocked_run(client)
        operator = token(client, "operator")
        approved = client.post(
            f"/api/v1/runs/{run_id}/approve",
            json={"note": "qa"},
            headers={"Authorization": f"Bearer {operator}"},
        )
        assert approved.status_code == 200

        with client.stream("GET", f"/api/v1/runs/{run_id}/events") as stream:
            assert stream.status_code == 200
            assert "text/event-stream" in stream.headers["content-type"]
            text = "".join(stream.iter_text())

        frames = [
            json.loads(line.removeprefix("data: "))
            for line in text.splitlines()
            if line.startswith("data: ")
        ]
        assert [frame["seq"] for frame in frames] == list(
            range(1, len(frames) + 1)
        )
        types = [frame["type"] for frame in frames]
        assert types[0] == "run.queued"
        assert "run.awaiting_approval" in types
        assert "approval.approved" in types
        assert types[-1] == "run.done"
        awaiting = frames[types.index("run.awaiting_approval")]
        assert awaiting["dryRun"]["digest"]


# 4. Secret redaction -----------------------------------------------------------

def test_secret_redaction_by_key_and_value() -> None:
    scrubbed = scrub(
        {
            "api_key": "sk-live-1234567890abcdef",
            "authorization": "Bearer abc.def.ghi",
            "nested": {"password": "hunter2", "note": "safe"},
            "mongodb_uri": "mongodb://user:pass@db:27017/app",
        }
    )
    rendered = json.dumps(scrubbed)
    assert "sk-live" not in rendered
    assert "hunter2" not in rendered
    assert "user:pass" not in rendered
    assert "[REDACTED]" in rendered
    assert scrubbed["nested"]["note"] == "safe"

    text = scrub_text("calling with Bearer abc.def.ghi and key sk-1234567890abcdef")
    assert "abc.def.ghi" not in text
    assert "sk-1234567890abcdef" not in text


# 5. RBAC enforcement -----------------------------------------------------------

@pytest.mark.parametrize(
    ("role", "expected"),
    [("viewer", 403), ("operator", 200), ("admin", 200)],
)
def test_rbac_on_approve(role: str, expected: int) -> None:
    client, _ = make_client()
    with client:
        run_id = blocked_run(client)
        response = client.post(
            f"/api/v1/runs/{run_id}/approve",
            json={},
            headers={"Authorization": f"Bearer {token(client, role)}"},
        )
        assert response.status_code == expected


def test_rbac_unauthenticated_and_bad_token() -> None:
    client, _ = make_client()
    with client:
        run_id = blocked_run(client)
        assert (
            client.post(f"/api/v1/runs/{run_id}/reject", json={}).status_code
            == 401
        )
        assert (
            client.post(
                f"/api/v1/runs/{run_id}/reject",
                json={},
                headers={"Authorization": "Bearer not.a.token"},
            ).status_code
            == 401
        )


# 6. Tampered-diff rejection ------------------------------------------------------

def test_tampered_diff_rejected_for_every_role() -> None:
    client, store = make_client()
    with client:
        run_id = blocked_run(client)
        stored = store.runs[run_id]
        assert stored.dry_run is not None
        stored.dry_run = stored.dry_run.model_copy(
            update={
                "diff_text": stored.dry_run.diff_text
                + "\n+ proposed: delete production"
            }
        )
        view = client.get(f"/api/v1/runs/{run_id}/approval")
        assert view.json()["signatureValid"] is False

        for role in ("operator", "admin"):
            response = client.post(
                f"/api/v1/runs/{run_id}/approve",
                json={},
                headers={"Authorization": f"Bearer {token(client, role)}"},
            )
            assert response.status_code == 409
            assert "signature" in response.json()["detail"]
        assert store.tool_invocations == []
        assert run_id not in store.approval_decisions


def test_token_spend_cap_fails_run_before_approval_gate() -> None:
    store, publisher = FakeStore(), FakePublisher()
    app = create_app(
        Settings(
            approval_signing_secret=SECRET,
            auth_jwt_secret=AUTH_SECRET,
            auth_allow_dev_tokens=True,
            token_spend_cap_per_run=1,
        ),
        store=store,
        publisher=publisher,
        llm=ReplayAdapter(),
        database=FakeDatabase(),
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/runs",
            json={
                "prompt": "kubernetes pod crashloop",
                "domain": "container_orchestration",
                "wait": True,
            },
        )
        assert response.json()["status"] == "failed"
        assert "token spend cap" in response.json()["turn"]["summary"]
        assert store.token_spend  # spend still recorded for audit
        assert store.approval_decisions == {}


def test_secret_in_prompt_scrubbed_before_persistence() -> None:
    client, store = make_client()
    with client:
        response = client.post(
            "/api/v1/runs",
            json={
                "prompt": "rotate secret sk-fakeverifykey1234567890abcdef now",
                "domain": "security_scanning",
                "wait": True,
            },
        )
        run_id = response.json()["runId"]
        stored = store.runs[run_id]
        assert "sk-fakeverifykey" not in stored.prompt
        assert "[REDACTED]" in stored.prompt


def test_expected_digest_pin_rejects_unreviewed_diff() -> None:
    client, store = make_client()
    with client:
        run_id = blocked_run(client)
        operator = token(client, "operator")
        wrong = client.post(
            f"/api/v1/runs/{run_id}/approve",
            json={"note": "tampered", "expectedDigest": "0" * 64},
            headers={"Authorization": f"Bearer {operator}"},
        )
        assert wrong.status_code == 409
        assert run_id not in store.approval_decisions
        digest = store.runs[run_id].dry_run.digest  # type: ignore[union-attr]
        right = client.post(
            f"/api/v1/runs/{run_id}/approve",
            json={"note": "reviewed", "expectedDigest": digest},
            headers={"Authorization": f"Bearer {operator}"},
        )
        assert right.status_code == 200
        assert right.json()["status"] == "done"
