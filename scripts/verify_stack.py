#!/usr/bin/env python3
"""Integrated stack verification against a running deployment.

Run after `make up` (Docker Compose) or against any environment:

    ORCHESTRATOR_URL=http://127.0.0.1:8000 WEB_URL=http://127.0.0.1:3000 \
        python3 scripts/verify_stack.py

Checks, in order: /healthz, /readyz (Mongo + Redis), web health and all
8 /agents/<domain> routes, one replay run per domain halting in
awaiting_approval with a valid HMAC signature, viewer 403, operator
approval, rejection, immutable second-decision 409, and SSE frame
ordering. Requires AUTH_ALLOW_DEV_TOKENS=true on the target (local /
non-production only). Exits non-zero on the first failure.
"""

import json
import os
import sys
import urllib.error
import urllib.request

ORCHESTRATOR = os.environ.get("ORCHESTRATOR_URL", "http://127.0.0.1:8000")
WEB = os.environ.get("WEB_URL", "http://127.0.0.1:3000")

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

PROMPTS = {
    "ci_cd": "pipeline failing, pin the action and open a pull request",
    "cloud_infra": "terraform drift on the vpc, snapshot before changes",
    "code_analysis": "extract the handler and add eager loading",
    "security_scanning": "critical vulnerability, rotate the leaked secret",
    "container_orchestration": "kubernetes pod crashloop, raise memory limits",
    "performance_monitoring": "p99 latency regression on checkout",
    "load_testing": "load test saturating the connection pool, scale replicas",
    "incident_response": "incident error rate spike, rollback the deploy",
}

failures: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    status = "PASS" if condition else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))
    if not condition:
        failures.append(name)


def request(
    method: str,
    url: str,
    body: dict | None = None,
    token: str | None = None,
) -> tuple[int, dict | str]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            text = response.read().decode()
            return response.status, _maybe_json(text)
    except urllib.error.HTTPError as exc:
        return exc.code, _maybe_json(exc.read().decode())


def _maybe_json(text: str) -> dict | str:
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def mint_token(actor: str, role: str) -> str:
    status, body = request(
        "POST",
        f"{ORCHESTRATOR}/api/v1/auth/dev-token",
        {"actor": actor, "role": role},
    )
    if status != 200 or not isinstance(body, dict):
        raise SystemExit(
            f"dev-token mint failed ({status}): {body}. "
            "Set AUTH_ALLOW_DEV_TOKENS=true on the target (non-production)."
        )
    return body["token"]


def main() -> int:
    status, body = request("GET", f"{ORCHESTRATOR}/healthz")
    check("orchestrator /healthz", status == 200, str(body)[:120])

    status, body = request("GET", f"{ORCHESTRATOR}/readyz")
    checks = body.get("checks", {}) if isinstance(body, dict) else {}
    check(
        "orchestrator /readyz (mongo + redis)",
        status == 200 and checks.get("mongodb") == "ok" and checks.get("redis") == "ok",
        str(checks),
    )

    status, _ = request("GET", f"{WEB}/api/health")
    check("web /api/health", status == 200)
    for domain in DOMAINS:
        status, _ = request("GET", f"{WEB}/agents/{domain}")
        check(f"web route /agents/{domain}", status == 200)

    run_ids: dict[str, str] = {}
    for domain in DOMAINS:
        status, body = request(
            "POST",
            f"{ORCHESTRATOR}/api/v1/runs",
            {"prompt": PROMPTS[domain], "domain": domain, "wait": True},
        )
        ok = (
            status == 201
            and isinstance(body, dict)
            and body.get("status") == "awaiting_approval"
            and bool(body.get("dryRun", {}).get("digest"))
        )
        check(f"run halts at approval gate: {domain}", ok, f"status={status}")
        if isinstance(body, dict) and body.get("runId"):
            run_ids[domain] = body["runId"]

    target = run_ids.get("container_orchestration")
    if target:
        status, body = request("GET", f"{ORCHESTRATOR}/api/v1/runs/{target}/approval")
        check(
            "dry-run signatureValid",
            status == 200 and isinstance(body, dict) and body.get("signatureValid") is True,
        )
        viewer = mint_token("vera", "viewer")
        status, _ = request(
            "POST", f"{ORCHESTRATOR}/api/v1/runs/{target}/approve", {}, viewer
        )
        check("viewer approve rejected 403", status == 403, f"got {status}")

        operator = mint_token("darsh", "operator")
        status, body = request(
            "POST",
            f"{ORCHESTRATOR}/api/v1/runs/{target}/approve",
            {"note": "verify_stack"},
            operator,
        )
        check(
            "operator approval resumes to done",
            status == 200 and isinstance(body, dict) and body.get("status") == "done",
        )
        status, _ = request(
            "POST", f"{ORCHESTRATOR}/api/v1/runs/{target}/reject", {}, operator
        )
        check("second decision immutable 409", status == 409, f"got {status}")

        status, text = request("GET", f"{ORCHESTRATOR}/api/v1/runs/{target}/events")
        seqs = []
        if isinstance(text, str):
            for line in text.splitlines():
                if line.startswith("data: "):
                    seqs.append(json.loads(line[6:])["seq"])
        check(
            "SSE frames ordered",
            status == 200 and seqs == list(range(1, len(seqs) + 1)) and len(seqs) >= 7,
            f"seqs={seqs}",
        )

    reject_target = run_ids.get("incident_response")
    if reject_target:
        operator = mint_token("darsh", "operator")
        status, body = request(
            "POST",
            f"{ORCHESTRATOR}/api/v1/runs/{reject_target}/reject",
            {"note": "verify_stack"},
            operator,
        )
        check(
            "rejection cancels to failed",
            status == 200 and isinstance(body, dict) and body.get("status") == "failed",
        )

    print()
    if failures:
        print(f"VERIFICATION FAILED: {len(failures)} check(s): {failures}")
        return 1
    print("VERIFICATION PASSED: integrated stack healthy, gate enforced.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
