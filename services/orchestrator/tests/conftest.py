"""Pytest bootstrap: replay mode, import paths.

The suite runs with LLM_MODE=replay only — no live provider is ever
called. Existing unittest-style tests are collected by pytest as-is.
"""

import os
import sys
from pathlib import Path

os.environ["LLM_MODE"] = "replay"

TESTS_DIR = Path(__file__).resolve().parent
ORCHESTRATOR_DIR = TESTS_DIR.parent
REPO_ROOT = ORCHESTRATOR_DIR.parents[1]

for path in (str(REPO_ROOT), str(ORCHESTRATOR_DIR), str(TESTS_DIR)):
    if path not in sys.path:
        sys.path.insert(0, path)
