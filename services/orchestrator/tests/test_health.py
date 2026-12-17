"""Orchestrator boot-contract tests (Slice 1).

Run from the repository root:
    PYTHONPATH=.:services/orchestrator \
        python3 -m unittest discover -s services/orchestrator/tests -v
"""

import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import LlmMode, Settings, create_app  # noqa: E402


def replay_settings() -> Settings:
    return Settings(
        llm_mode=LlmMode.REPLAY,
        mongodb_uri="mongodb://127.0.0.1:27017/signet",
        mongodb_db="signet",
        redis_url="redis://127.0.0.1:6379/0",
    )


class TestHealth(unittest.TestCase):
    def test_health_reports_replay_and_all_domains(self) -> None:
        with TestClient(create_app(replay_settings())) as client:
            response = client.get("/health")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["service"], "orchestrator")
        self.assertEqual(body["llmMode"], "replay")
        self.assertEqual(
            body["domains"],
            [
                "ci_cd",
                "cloud_infra",
                "code_analysis",
                "security_scanning",
                "container_orchestration",
                "performance_monitoring",
                "load_testing",
                "incident_response",
            ],
        )

    def test_ready_is_503_when_dependencies_are_down(self) -> None:
        settings = Settings(
            llm_mode=LlmMode.REPLAY,
            mongodb_uri="mongodb://127.0.0.1:1/signet",
            mongodb_db="signet",
            redis_url="redis://127.0.0.1:1/0",
        )
        with TestClient(create_app(settings)) as client:
            response = client.get("/ready")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["status"], "not_ready")


class TestSettings(unittest.TestCase):
    def test_replay_is_the_default_mode(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(Settings.from_env().llm_mode, LlmMode.REPLAY)

    def test_live_mode_without_api_key_refuses_to_start(self) -> None:
        with mock.patch.dict(os.environ, {"LLM_MODE": "live"}, clear=True):
            with self.assertRaises(RuntimeError):
                Settings.from_env()

    def test_unknown_mode_refuses_to_start(self) -> None:
        with mock.patch.dict(os.environ, {"LLM_MODE": "auto"}, clear=True):
            with self.assertRaises(RuntimeError):
                Settings.from_env()


if __name__ == "__main__":
    unittest.main()
