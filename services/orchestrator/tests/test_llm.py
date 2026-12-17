"""LLM adapter tests: replay determinism and provider wire formats."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402

from app.config import LlmMode, LlmProvider, Settings  # noqa: E402
from app.llm.anthropic_provider import AnthropicAdapter  # noqa: E402
from app.llm.base import LlmError, parse_turn_draft  # noqa: E402
from app.llm.factory import build_llm_adapter  # noqa: E402
from app.llm.openai_provider import OpenAiAdapter  # noqa: E402
from app.llm.replay import ReplayAdapter  # noqa: E402
from packages.contracts.schemas import AgentDomain  # noqa: E402

TURN_JSON = json.dumps(
    {
        "summary": "Found the cause.",
        "proposedActions": [
            {
                "id": "fix-1",
                "title": "Apply the fix",
                "description": "Fixes it.",
                "requiresApproval": True,
            }
        ],
    }
)


class TestReplay(unittest.IsolatedAsyncioTestCase):
    async def test_all_eight_domains_have_deterministic_fixtures(self) -> None:
        adapter = ReplayAdapter()
        for domain in AgentDomain:
            first = await adapter.complete_turn(
                domain=domain, system_prompt="sys", prompt="investigate this"
            )
            second = await adapter.complete_turn(
                domain=domain, system_prompt="sys", prompt="investigate this"
            )
            self.assertEqual(first.draft, second.draft)
            self.assertEqual(first.usage, second.usage)
            self.assertTrue(first.draft.summary)
            self.assertTrue(first.draft.proposed_actions)
            self.assertEqual(first.provider, "replay")

    async def test_factory_defaults_to_replay(self) -> None:
        adapter = build_llm_adapter(Settings())
        self.assertIsInstance(adapter, ReplayAdapter)


class TestProviders(unittest.IsolatedAsyncioTestCase):
    async def test_openai_wire_format_and_usage(self) -> None:
        seen: dict[str, object] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["url"] = str(request.url)
            seen["auth"] = request.headers.get("authorization")
            seen["body"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": TURN_JSON}}],
                    "usage": {"prompt_tokens": 11, "completion_tokens": 7},
                },
            )

        adapter = OpenAiAdapter(
            api_key="sk-testkey",
            model="gpt-test",
            base_url="https://api.openai.com/v1",
            transport=httpx.MockTransport(handler),
        )
        result = await adapter.complete_turn(
            domain=AgentDomain.CI_CD, system_prompt="sys", prompt="why red?"
        )
        self.assertEqual(seen["url"], "https://api.openai.com/v1/chat/completions")
        self.assertEqual(seen["auth"], "Bearer sk-testkey")
        self.assertEqual(seen["body"]["model"], "gpt-test")
        self.assertEqual(result.draft.summary, "Found the cause.")
        self.assertEqual(result.usage.total_tokens, 18)
        await adapter.aclose()

    async def test_local_openai_compatible_without_key(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            self.assertNotIn("authorization", request.headers)
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": TURN_JSON}}]},
            )

        adapter = OpenAiAdapter(
            api_key="",
            model="llama3.1",
            base_url="http://127.0.0.1:11434/v1",
            provider_name="local",
            transport=httpx.MockTransport(handler),
        )
        result = await adapter.complete_turn(
            domain=AgentDomain.LOAD_TESTING, system_prompt="sys", prompt="ramp"
        )
        self.assertEqual(result.provider, "local")
        await adapter.aclose()

    async def test_anthropic_wire_format_and_usage(self) -> None:
        seen: dict[str, object] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["url"] = str(request.url)
            seen["key"] = request.headers.get("x-api-key")
            seen["version"] = request.headers.get("anthropic-version")
            seen["body"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "content": [{"type": "text", "text": TURN_JSON}],
                    "usage": {"input_tokens": 13, "output_tokens": 5},
                },
            )

        adapter = AnthropicAdapter(
            api_key="sk-ant-test",
            model="claude-test",
            transport=httpx.MockTransport(handler),
        )
        result = await adapter.complete_turn(
            domain=AgentDomain.INCIDENT_RESPONSE,
            system_prompt="sys",
            prompt="errors spiking",
        )
        self.assertEqual(seen["url"], "https://api.anthropic.com/v1/messages")
        self.assertEqual(seen["key"], "sk-ant-test")
        self.assertEqual(seen["version"], "2023-06-01")
        self.assertEqual(result.usage.total_tokens, 18)
        await adapter.aclose()

    async def test_provider_error_is_scrubbed(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                401, text="bad key sk-ant-supersecretvalue123"
            )

        adapter = AnthropicAdapter(
            api_key="sk-ant-test",
            model="claude-test",
            transport=httpx.MockTransport(handler),
        )
        with self.assertRaises(LlmError) as ctx:
            await adapter.complete_turn(
                domain=AgentDomain.CI_CD, system_prompt="sys", prompt="x"
            )
        self.assertNotIn("sk-ant-supersecretvalue123", str(ctx.exception))
        await adapter.aclose()

    def test_parse_turn_draft_tolerates_code_fences(self) -> None:
        draft = parse_turn_draft(f"```json\n{TURN_JSON}\n```")
        self.assertEqual(draft.summary, "Found the cause.")

    def test_parse_turn_draft_rejects_garbage(self) -> None:
        with self.assertRaises(LlmError):
            parse_turn_draft("not json at all")


class TestLiveValidation(unittest.TestCase):
    def test_live_anthropic_without_key_refuses(self) -> None:
        settings = Settings(
            llm_mode=LlmMode.LIVE, llm_provider=LlmProvider.ANTHROPIC
        )
        with self.assertRaises(RuntimeError):
            build_llm_adapter(settings)

    def test_live_local_needs_no_key(self) -> None:
        settings = Settings(
            llm_mode=LlmMode.LIVE,
            llm_provider=LlmProvider.LOCAL,
            approval_signing_secret="test-signing-secret",
            auth_jwt_secret="test-auth-secret",
        )
        adapter = build_llm_adapter(settings)
        self.assertEqual(adapter.provider_name, "local")


if __name__ == "__main__":
    unittest.main()
