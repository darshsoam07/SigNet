#!/usr/bin/env python3
"""Fail when packages/contracts/schemas.ts and schemas.py drift apart.

The check is deliberately mechanical: every domain value, run-status
value and AgentTurn/ProposedAction wire field must appear in both files.
Run from the repository root:

    python3 scripts/check_contract_parity.py
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TS = ROOT / "packages" / "contracts" / "schemas.ts"
PY = ROOT / "packages" / "contracts" / "schemas.py"

DOMAINS = [
    "ci_cd",
    "cloud_infra",
    "code_analysis",
    "security_scanning",
    "container_orchestration",
    "performance_monitoring",
    "load_testing",
    "incident_response",
]
STATUSES = ["queued", "running", "awaiting_approval", "done", "failed"]
WIRE_FIELDS = [
    "runId",
    "domain",
    "status",
    "summary",
    "proposedActions",
    "id",
    "title",
    "description",
    "requiresApproval",
]


def main() -> int:
    ts = TS.read_text(encoding="utf-8")
    py = PY.read_text(encoding="utf-8")
    failures: list[str] = []

    for value in DOMAINS + STATUSES:
        if f'"{value}"' not in ts:
            failures.append(f"schemas.ts is missing the value {value!r}")
        if f'"{value}"' not in py:
            failures.append(f"schemas.py is missing the value {value!r}")

    for field in WIRE_FIELDS:
        if field not in ts:
            failures.append(f"schemas.ts is missing the wire field {field!r}")
        if field not in py:
            failures.append(f"schemas.py is missing the wire field {field!r}")

    if failures:
        for failure in failures:
            print(f"PARITY FAILURE: {failure}", file=sys.stderr)
        return 1

    print(
        "Contract parity OK: "
        f"{len(DOMAINS)} domains, {len(STATUSES)} run statuses, "
        f"{len(WIRE_FIELDS)} wire fields present in schemas.ts and schemas.py."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
