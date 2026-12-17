"""Structured JSON logging + secret scrubbing tests."""

import io
import json
import logging
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.logging_config import JsonFormatter, scrub, scrub_text  # noqa: E402


class TestScrubbing(unittest.TestCase):
    def test_sensitive_keys_redacted_recursively(self) -> None:
        payload = scrub(
            {
                "api_key": "sk-live123456",
                "nested": {"authorization": "Bearer abc", "keep": "visible"},
                "list": [{"password": "hunter2"}],
            }
        )
        self.assertEqual(payload["api_key"], "[REDACTED]")
        self.assertEqual(payload["nested"]["authorization"], "[REDACTED]")
        self.assertEqual(payload["nested"]["keep"], "visible")
        self.assertEqual(payload["list"][0]["password"], "[REDACTED]")

    def test_secret_patterns_scrubbed_in_text(self) -> None:
        text = scrub_text(
            "key sk-ant-abcdefgh12345678 via Bearer token.value-1 "
            "at mongodb://user:pass@host:27017/db"
        )
        self.assertNotIn("sk-ant-abcdefgh12345678", text)
        self.assertNotIn("token.value-1", text)
        self.assertNotIn("user:pass", text)

    def test_json_formatter_emits_one_scrubbed_object(self) -> None:
        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        handler.setFormatter(JsonFormatter())
        logger = logging.getLogger("test-json")
        logger.handlers = [handler]
        logger.setLevel(logging.INFO)
        logger.propagate = False
        logger.info(
            "started with sk-secretvalue123",
            extra={"fields": {"runId": "run_1", "api_key": "sk-secretvalue123"}},
        )
        payload = json.loads(stream.getvalue())
        self.assertEqual(payload["level"], "INFO")
        self.assertEqual(payload["runId"], "run_1")
        self.assertEqual(payload["api_key"], "[REDACTED]")
        self.assertNotIn("sk-secretvalue123", stream.getvalue())


if __name__ == "__main__":
    unittest.main()
