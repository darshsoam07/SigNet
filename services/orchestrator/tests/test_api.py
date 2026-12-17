"""API tests: runs, history, SSE, healthz/readyz (Slice 2)."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.llm.replay import ReplayAdapter  # noqa: E402
from app.main import create_app  # noqa: E402
from fakes import FakePublisher, FakeStore  # noqa: E402


class FakeDatabase:
    def __init__(self, mongo_ok: bool = True, redis_ok: bool = True) -> None:
        self._mongo_ok = mongo_ok
        self._redis_ok = redis_ok

    async def ping_mongodb(self) -> bool:
        return self._mongo_ok

    async def ping_redis(self) -> bool:
        return self._redis_ok

    async def close(self) -> None:
        return None


def make_client(mongo_ok: bool = True, redis_ok: bool = True):
    store, publisher = FakeStore(), FakePublisher()
    app = create_app(
        Settings(auth_allow_dev_tokens=True),
        store=store,
        publisher=publisher,
        llm=ReplayAdapter(),
        database=FakeDatabase(mongo_ok, redis_ok),
    )
    return TestClient(app), store, publisher


class TestApi(unittest.TestCase):
    def test_healthz_and_readyz(self) -> None:
        client, _, _ = make_client()
        with client:
            health = client.get("/healthz")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(health.json()["llmMode"], "replay")
            self.assertEqual(len(health.json()["domains"]), 8)
            ready = client.get("/readyz")
            self.assertEqual(ready.status_code, 200)
            self.assertEqual(
                ready.json()["checks"], {"mongodb": "ok", "redis": "ok"}
            )
            # Slice 1 aliases still work.
            self.assertEqual(client.get("/health").status_code, 200)
            self.assertEqual(client.get("/ready").status_code, 200)

    def test_readyz_503_when_dependency_down(self) -> None:
        client, _, _ = make_client(redis_ok=False)
        with client:
            ready = client.get("/readyz")
            self.assertEqual(ready.status_code, 503)
            self.assertEqual(ready.json()["checks"]["redis"], "unreachable")

    def test_start_run_wait_history_and_sse(self) -> None:
        client, store, _ = make_client()
        with client:
            created = client.post(
                "/api/v1/runs",
                json={
                    "prompt": "kubernetes pod crashloop after rollout",
                    "wait": True,
                },
            )
            self.assertEqual(created.status_code, 201)
            body = created.json()
            self.assertEqual(body["domain"], "container_orchestration")
            self.assertEqual(body["status"], "awaiting_approval")
            self.assertEqual(body["turn"]["runId"], body["runId"])
            run_id = body["runId"]

            history = client.get("/api/v1/runs")
            self.assertEqual(history.status_code, 200)
            self.assertEqual(len(history.json()["runs"]), 1)

            filtered = client.get(
                "/api/v1/runs", params={"domain": "ci_cd"}
            )
            self.assertEqual(filtered.json()["runs"], [])

            fetched = client.get(f"/api/v1/runs/{run_id}")
            self.assertEqual(fetched.status_code, 200)
            self.assertEqual(len(fetched.json()["events"]), 4)
            self.assertTrue(fetched.json()["dryRun"]["digest"])
            self.assertTrue(fetched.json()["dryRun"]["signature"])
            self.assertEqual(len(store.token_spend), 1)

            token = client.post(
                "/api/v1/auth/dev-token",
                json={"actor": "darsh", "role": "operator"},
            ).json()["token"]
            approved = client.post(
                f"/api/v1/runs/{run_id}/approve",
                json={"note": "verified in test"},
                headers={"Authorization": f"Bearer {token}"},
            )
            self.assertEqual(approved.status_code, 200)
            self.assertEqual(approved.json()["status"], "done")

            with client.stream("GET", f"/api/v1/runs/{run_id}/events") as stream:
                text = "".join(stream.iter_text())
            self.assertIn("event: run.queued", text)
            self.assertIn("event: agent.turn", text)
            self.assertIn("event: run.awaiting_approval", text)
            self.assertIn("event: approval.approved", text)
            self.assertIn("event: run.done", text)
            frames = [
                json.loads(line[len("data: ") :])
                for line in text.splitlines()
                if line.startswith("data: ")
            ]
            self.assertEqual(
                [frame["seq"] for frame in frames], [1, 2, 3, 4, 5, 6, 7]
            )

    def test_start_run_async_returns_202_queued(self) -> None:
        client, _, _ = make_client()
        with client:
            created = client.post(
                "/api/v1/runs",
                json={"prompt": "scan for cve vulnerability", "domain": "security_scanning"},
            )
            self.assertEqual(created.status_code, 202)
            self.assertIn(
                created.json()["status"], ("queued", "awaiting_approval")
            )

    def test_unroutable_prompt_is_422_with_domains(self) -> None:
        client, _, _ = make_client()
        with client:
            response = client.post(
                "/api/v1/runs", json={"prompt": "hello there"}
            )
            self.assertEqual(response.status_code, 422)
            self.assertEqual(len(response.json()["detail"]["domains"]), 8)

    def test_unknown_run_is_404(self) -> None:
        client, _, _ = make_client()
        with client:
            self.assertEqual(client.get("/api/v1/runs/run_nope").status_code, 404)
            self.assertEqual(
                client.get("/api/v1/runs/run_nope/events").status_code, 404
            )


if __name__ == "__main__":
    unittest.main()


class TestCors(unittest.TestCase):
    def test_web_origin_is_allowed(self) -> None:
        client, _, _ = make_client()
        with client:
            response = client.get(
                "/healthz", headers={"Origin": "http://127.0.0.1:3000"}
            )
            self.assertEqual(
                response.headers.get("access-control-allow-origin"),
                "http://127.0.0.1:3000",
            )
