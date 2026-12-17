"""Contract tests for packages/contracts/schemas.py.

Run from the repository root:
    python3 -m unittest discover -s packages/contracts -p 'test_*.py' -v
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from pydantic import ValidationError  # noqa: E402

from packages.contracts.schemas import (  # noqa: E402
    AgentDomain,
    AgentTurn,
    ProposedAction,
    RunStatus,
)

EXPECTED_DOMAINS = [
    "ci_cd",
    "cloud_infra",
    "code_analysis",
    "security_scanning",
    "container_orchestration",
    "performance_monitoring",
    "load_testing",
    "incident_response",
]

EXPECTED_STATUSES = [
    "queued",
    "running",
    "awaiting_approval",
    "done",
    "failed",
]


class TestContracts(unittest.TestCase):
    def test_eight_specialist_domains(self) -> None:
        self.assertEqual([domain.value for domain in AgentDomain], EXPECTED_DOMAINS)

    def test_run_status_values(self) -> None:
        self.assertEqual([status.value for status in RunStatus], EXPECTED_STATUSES)

    def test_agent_turn_round_trips_camel_case_wire_format(self) -> None:
        wire = {
            "runId": "run_01",
            "domain": "ci_cd",
            "status": "awaiting_approval",
            "summary": "Pipeline failed at the test stage.",
            "proposedActions": [
                {
                    "id": "act_01",
                    "title": "Re-run the failed jobs",
                    "description": "Re-runs only the failed test jobs.",
                    "requiresApproval": True,
                }
            ],
        }
        turn = AgentTurn.model_validate(wire)
        self.assertEqual(turn.run_id, "run_01")
        self.assertEqual(turn.domain, AgentDomain.CI_CD)
        self.assertEqual(turn.status, RunStatus.AWAITING_APPROVAL)
        self.assertEqual(turn.model_dump(by_alias=True, mode="json"), wire)

    def test_proposed_actions_may_be_empty_but_must_be_present(self) -> None:
        turn = AgentTurn(
            run_id="run_02",
            domain=AgentDomain.INCIDENT_RESPONSE,
            status=RunStatus.RUNNING,
            summary="Collecting signals.",
            proposed_actions=[],
        )
        self.assertEqual(turn.proposed_actions, [])
        with self.assertRaises(ValidationError):
            AgentTurn.model_validate(
                {
                    "runId": "run_02",
                    "domain": "incident_response",
                    "status": "running",
                    "summary": "Missing proposedActions.",
                }
            )

    def test_unknown_domain_is_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            AgentTurn.model_validate(
                {
                    "runId": "run_03",
                    "domain": "billing",
                    "status": "queued",
                    "summary": "Not a specialist domain.",
                    "proposedActions": [],
                }
            )

    def test_unknown_status_is_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            AgentTurn.model_validate(
                {
                    "runId": "run_04",
                    "domain": "load_testing",
                    "status": "paused",
                    "summary": "Not a run status.",
                    "proposedActions": [],
                }
            )

    def test_empty_summary_is_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            AgentTurn(
                run_id="run_05",
                domain=AgentDomain.SECURITY_SCANNING,
                status=RunStatus.DONE,
                summary="",
                proposed_actions=[
                    ProposedAction(
                        id="act_02",
                        title="Rotate the leaked token",
                        description="Revokes and reissues the token.",
                        requires_approval=True,
                    )
                ],
            )


if __name__ == "__main__":
    unittest.main()
