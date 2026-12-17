"""Supervisor routing and run-lifecycle tests (Slice 2)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.agents.supervisor import (  # noqa: E402
    SupervisorRouter,
    UnroutablePromptError,
    classify_prompt,
)
from app.llm.base import LlmAdapter, LlmError, LlmResult, LlmTurnDraft, TokenUsage  # noqa: E402
from app.llm.replay import ReplayAdapter  # noqa: E402
from app.models import RunEventType  # noqa: E402
from fakes import FakePublisher, FakeStore  # noqa: E402
from packages.contracts.schemas import AgentDomain, ProposedAction, RunStatus  # noqa: E402


def make_supervisor(llm: LlmAdapter | None = None):
    store, publisher = FakeStore(), FakePublisher()
    supervisor = SupervisorRouter(
        store=store,
        publisher=publisher,
        llm=llm or ReplayAdapter(),
        llm_mode="replay",
    )
    return supervisor, store, publisher


class FailingAdapter(LlmAdapter):
    provider_name = "failing"
    model_name = "failing-model"

    async def complete_turn(self, *, domain, system_prompt, prompt):
        raise LlmError("provider exploded with key sk-testsecret123456")


class NoActionAdapter(LlmAdapter):
    provider_name = "quiet"
    model_name = "quiet-model"

    async def complete_turn(self, *, domain, system_prompt, prompt):
        return LlmResult(
            draft=LlmTurnDraft(summary="All clear.", proposed_actions=[]),
            usage=TokenUsage(input_tokens=3, output_tokens=2),
            provider=self.provider_name,
            model=self.model_name,
        )


class UnapprovedActionAdapter(LlmAdapter):
    provider_name = "eager"
    model_name = "eager-model"

    async def complete_turn(self, *, domain, system_prompt, prompt):
        return LlmResult(
            draft=LlmTurnDraft(
                summary="I would like to change things.",
                proposed_actions=[
                    ProposedAction(
                        id="act-1",
                        title="Change the thing",
                        description="Changes it.",
                        requires_approval=False,
                    )
                ],
            ),
            usage=TokenUsage(input_tokens=1, output_tokens=1),
            provider=self.provider_name,
            model=self.model_name,
        )


class TestClassification(unittest.TestCase):
    def test_keyword_routing_covers_domains(self) -> None:
        cases = {
            "the pipeline build failed in github actions": AgentDomain.CI_CD,
            "aws cloud cost for this instance is climbing": AgentDomain.CLOUD_INFRA,
            "code review: this refactor adds complexity": AgentDomain.CODE_ANALYSIS,
            "a cve vulnerability and a leaked secret": AgentDomain.SECURITY_SCANNING,
            "kubernetes pod in crashloop with oom kills": AgentDomain.CONTAINER_ORCHESTRATION,
            "p95 latency regression on the slow endpoint": AgentDomain.PERFORMANCE_MONITORING,
            "load test ramp in k6 at high rps": AgentDomain.LOAD_TESTING,
            "incident: error rate spike, consider rollback": AgentDomain.INCIDENT_RESPONSE,
        }
        for prompt, expected in cases.items():
            with self.subTest(prompt=prompt):
                self.assertEqual(classify_prompt(prompt), expected)

    def test_unroutable_prompt_raises(self) -> None:
        with self.assertRaises(UnroutablePromptError):
            classify_prompt("hello there, nice weather")


class TestSupervisorLifecycle(unittest.IsolatedAsyncioTestCase):
    async def test_replay_run_parks_in_awaiting_approval(self) -> None:
        supervisor, store, publisher = make_supervisor()
        run, turn = await supervisor.run_to_completion(
            prompt="pipeline build failed", domain=AgentDomain.CI_CD
        )
        self.assertEqual(turn.status, RunStatus.AWAITING_APPROVAL)
        self.assertEqual(run.status, RunStatus.AWAITING_APPROVAL)
        self.assertTrue(turn.proposed_actions)
        self.assertTrue(
            all(action.requires_approval for action in turn.proposed_actions)
        )
        stored = await store.get_run(run.run_id)
        self.assertEqual(stored.status, RunStatus.AWAITING_APPROVAL)
        self.assertEqual(len(stored.turns), 1)
        self.assertEqual(
            [event.type for event in publisher.published],
            [
                RunEventType.RUN_QUEUED,
                RunEventType.RUN_STARTED,
                RunEventType.AGENT_TURN,
                RunEventType.RUN_AWAITING_APPROVAL,
            ],
        )
        self.assertEqual(
            [event.seq for event in publisher.published], [1, 2, 3, 4]
        )
        self.assertEqual(len(store.token_spend), 1)
        self.assertEqual(store.token_spend[0]["provider"], "replay")

    async def test_no_actions_means_done(self) -> None:
        supervisor, _, publisher = make_supervisor(NoActionAdapter())
        _, turn = await supervisor.run_to_completion(
            prompt="check latency", domain=AgentDomain.PERFORMANCE_MONITORING
        )
        self.assertEqual(turn.status, RunStatus.DONE)
        self.assertEqual(publisher.published[-1].type, RunEventType.RUN_DONE)

    async def test_supervisor_forces_approval_on_every_action(self) -> None:
        supervisor, _, _ = make_supervisor(UnapprovedActionAdapter())
        _, turn = await supervisor.run_to_completion(
            prompt="do it", domain=AgentDomain.CLOUD_INFRA
        )
        self.assertEqual(turn.status, RunStatus.AWAITING_APPROVAL)
        self.assertTrue(turn.proposed_actions[0].requires_approval)

    async def test_llm_failure_settles_failed_and_scrubs_secret(self) -> None:
        supervisor, store, publisher = make_supervisor(FailingAdapter())
        run, turn = await supervisor.run_to_completion(
            prompt="scan it", domain=AgentDomain.SECURITY_SCANNING
        )
        self.assertEqual(turn.status, RunStatus.FAILED)
        self.assertNotIn("sk-testsecret123456", turn.summary)
        self.assertEqual((await store.get_run(run.run_id)).status, RunStatus.FAILED)
        self.assertEqual(publisher.published[-1].type, RunEventType.RUN_FAILED)

    async def test_explicit_domain_wins_over_keywords(self) -> None:
        supervisor, _, _ = make_supervisor()
        run = await supervisor.start_run(
            prompt="kubernetes pod crashloop", domain=AgentDomain.CI_CD
        )
        self.assertEqual(run.domain, AgentDomain.CI_CD)
        self.assertEqual(run.status, RunStatus.QUEUED)


if __name__ == "__main__":
    unittest.main()
