"""Slice 4 approval-gate tests: policy, signing, auth, decisions."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient  # noqa: E402

from app.auth import Role, issue_jwt, sign_actor_header, verify_jwt  # noqa: E402
from app.config import Settings  # noqa: E402
from app.llm.replay import ReplayAdapter  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import MutationKind  # noqa: E402
from app.policy import build_dry_run, classify_action, verify_dry_run  # noqa: E402
from fakes import FakePublisher, FakeStore  # noqa: E402
from packages.contracts.schemas import AgentDomain, ProposedAction  # noqa: E402
from test_api import FakeDatabase  # noqa: E402

SECRET = "test-approval-signing-secret"
AUTH_SECRET = "test-auth-jwt-secret"


def make_client(dev_tokens: bool = True):
    store, publisher = FakeStore(), FakePublisher()
    app = create_app(
        Settings(
            approval_signing_secret=SECRET,
            auth_jwt_secret=AUTH_SECRET,
            auth_allow_dev_tokens=dev_tokens,
        ),
        store=store,
        publisher=publisher,
        llm=ReplayAdapter(),
        database=FakeDatabase(),
    )
    return TestClient(app), store, publisher


def start_blocked_run(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/runs",
        json={
            "prompt": "kubernetes pod crashloop, raise memory limits",
            "domain": "container_orchestration",
            "wait": True,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def token_for(client: TestClient, role: str, actor: str = "darsh") -> str:
    response = client.post(
        "/api/v1/auth/dev-token", json={"actor": actor, "role": role}
    )
    assert response.status_code == 200, response.text
    return response.json()["token"]


class TestPolicy(unittest.TestCase):
    def test_mutation_classification(self) -> None:
        cases = [
            ("Open a pull request for the fix", MutationKind.PULL_REQUEST),
            ("Scale replicas to 6", MutationKind.WORKLOAD_SCALING),
            ("Rollback the latest deploy", MutationKind.INFRASTRUCTURE_CHANGE),
            ("Rotate the leaked secret", MutationKind.SECURITY_CHANGE),
            ("Extract the handler function", MutationKind.CODE_CHANGE),
            ("Do the thing", MutationKind.PROPOSED_CHANGE),
        ]
        for title, expected in cases:
            action = ProposedAction(
                id="a1", title=title, description=title, requires_approval=True
            )
            self.assertEqual(classify_action(action), expected, title)

    def test_dry_run_signature_and_tamper_detection(self) -> None:
        action = ProposedAction(
            id="scale-1",
            title="Scale replicas to 6",
            description="Scales the workload.",
            requires_approval=True,
        )
        dry_run = build_dry_run(
            run_id="run_test",
            domain=AgentDomain.CONTAINER_ORCHESTRATION,
            actions=[action],
            signing_secret=SECRET,
        )
        self.assertEqual(len(dry_run.digest), 64)
        self.assertEqual(len(dry_run.signature), 64)
        self.assertIn("+ proposed: Scale replicas to 6", dry_run.diff_text)
        self.assertTrue(verify_dry_run(dry_run, SECRET))
        self.assertFalse(verify_dry_run(dry_run, "wrong-secret"))
        tampered = dry_run.model_copy(
            update={"diff_text": dry_run.diff_text + "\n+ proposed: delete prod"}
        )
        self.assertFalse(verify_dry_run(tampered, SECRET))


class TestAuth(unittest.TestCase):
    def test_jwt_round_trip_and_expiry(self) -> None:
        token = issue_jwt("darsh", Role.OPERATOR, AUTH_SECRET)
        actor = verify_jwt(token, AUTH_SECRET)
        self.assertEqual(actor.name, "darsh")
        self.assertTrue(actor.role.can_decide)
        self.assertFalse(Role.VIEWER.can_decide)
        expired = issue_jwt("darsh", Role.ADMIN, AUTH_SECRET, ttl_seconds=-10)
        with self.assertRaises(Exception):
            verify_jwt(expired, AUTH_SECRET)
        with self.assertRaises(Exception):
            verify_jwt(token, "wrong-secret")


class TestApprovalFlow(unittest.TestCase):
    def test_blocked_mutation_then_operator_approval_resumes(self) -> None:
        client, store, publisher = make_client()
        with client:
            body = start_blocked_run(client)
            self.assertEqual(body["status"], "awaiting_approval")
            self.assertTrue(body["dryRun"]["digest"])
            run_id = body["runId"]

            view = client.get(f"/api/v1/runs/{run_id}/approval")
            self.assertEqual(view.status_code, 200)
            self.assertTrue(view.json()["signatureValid"])
            self.assertIsNone(view.json()["decision"])

            # No auth -> 401, viewer -> 403.
            self.assertEqual(
                client.post(f"/api/v1/runs/{run_id}/approve", json={}).status_code,
                401,
            )
            viewer = token_for(client, "viewer", actor="vera")
            self.assertEqual(
                client.post(
                    f"/api/v1/runs/{run_id}/approve",
                    json={},
                    headers={"Authorization": f"Bearer {viewer}"},
                ).status_code,
                403,
            )

            operator = token_for(client, "operator")
            approved = client.post(
                f"/api/v1/runs/{run_id}/approve",
                json={"note": "diff reviewed"},
                headers={"Authorization": f"Bearer {operator}"},
            )
            self.assertEqual(approved.status_code, 200, approved.text)
            self.assertEqual(approved.json()["status"], "done")
            self.assertEqual(approved.json()["decision"]["decision"], "approved")
            self.assertEqual(approved.json()["decision"]["decidedBy"], "darsh")
            self.assertTrue(store.tool_invocations)
            self.assertTrue(
                all(
                    inv["status"] == "executed_simulated"
                    for inv in store.tool_invocations
                )
            )
            self.assertIn(
                "approval.approved",
                [event.type.value for event in publisher.published],
            )

            # Immutable: a second decision conflicts.
            again = client.post(
                f"/api/v1/runs/{run_id}/reject",
                json={},
                headers={"Authorization": f"Bearer {operator}"},
            )
            self.assertEqual(again.status_code, 409)

    def test_rejection_cancels_execution(self) -> None:
        client, store, _ = make_client()
        with client:
            body = start_blocked_run(client)
            run_id = body["runId"]
            admin = token_for(client, "admin", actor="ada")
            rejected = client.post(
                f"/api/v1/runs/{run_id}/reject",
                json={"note": "too risky during peak"},
                headers={"Authorization": f"Bearer {admin}"},
            )
            self.assertEqual(rejected.status_code, 200, rejected.text)
            self.assertEqual(rejected.json()["status"], "failed")
            self.assertIn("cancelled", rejected.json()["turn"]["summary"])
            self.assertEqual(store.tool_invocations, [])
            decision = store.approval_decisions[run_id]
            self.assertEqual(decision.decision, "rejected")
            self.assertEqual(decision.note, "too risky during peak")

    def test_signed_header_auth(self) -> None:
        client, _, _ = make_client()
        with client:
            run_id = start_blocked_run(client)["runId"]
            signature = sign_actor_header("automation", Role.OPERATOR, AUTH_SECRET)
            response = client.post(
                f"/api/v1/runs/{run_id}/approve",
                json={},
                headers={
                    "X-Actor": "automation",
                    "X-Role": "operator",
                    "X-Signature": signature,
                },
            )
            self.assertEqual(response.status_code, 200, response.text)

    def test_tampered_diff_cannot_be_approved(self) -> None:
        client, store, _ = make_client()
        with client:
            run_id = start_blocked_run(client)["runId"]
            stored = store.runs[run_id]
            assert stored.dry_run is not None
            stored.dry_run = stored.dry_run.model_copy(
                update={"diff_text": stored.dry_run.diff_text + "\n+ evil"}
            )
            operator = token_for(client, "operator")
            response = client.post(
                f"/api/v1/runs/{run_id}/approve",
                json={},
                headers={"Authorization": f"Bearer {operator}"},
            )
            self.assertEqual(response.status_code, 409)
            self.assertIn("signature", response.json()["detail"])
            view = client.get(f"/api/v1/runs/{run_id}/approval")
            self.assertFalse(view.json()["signatureValid"])

    def test_dev_tokens_disabled_by_default(self) -> None:
        client, _, _ = make_client(dev_tokens=False)
        with client:
            response = client.post(
                "/api/v1/auth/dev-token",
                json={"actor": "darsh", "role": "admin"},
            )
            self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
