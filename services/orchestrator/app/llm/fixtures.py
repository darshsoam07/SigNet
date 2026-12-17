"""Deterministic offline replay fixtures, one per specialist domain.

Same domain + same prompt always produces the same turn and the same
token usage: no clock, no randomness, no network. Fixtures flow through
the same contracts, persistence, streaming and approval gate as live
turns, so what is tested in replay is what runs in live (ADR 0001).
"""

import hashlib

from packages.contracts.schemas import AgentDomain, ProposedAction

from app.llm.base import LlmTurnDraft, TokenUsage

_FIXTURES: dict[AgentDomain, tuple[str, list[ProposedAction]]] = {
    AgentDomain.CI_CD: (
        "The pipeline is failing at the test stage while build and lint "
        "pass. The failure pattern matches a flaky integration test "
        "rather than a code regression: it passes on retry and fails "
        "only under parallel execution.",
        [
            ProposedAction(
                id="rerun-failed-jobs",
                title="Re-run only the failed CI jobs",
                description=(
                    "Re-runs the failed test jobs with the same commit to "
                    "confirm flakiness before any code change is made."
                ),
                requires_approval=True,
            ),
            ProposedAction(
                id="quarantine-flaky-test",
                title="Quarantine the flaky integration test",
                description=(
                    "Marks the test as quarantined so it reports without "
                    "blocking merges until its race condition is fixed."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.CLOUD_INFRA: (
        "Compute spend is concentrated in two always-on instance groups "
        "running below 15% average CPU, and three unattached volumes are "
        "still being billed. Nothing here needs a resize during peak "
        "hours; the waste is in idle capacity.",
        [
            ProposedAction(
                id="snapshot-unattached-volumes",
                title="Snapshot then delete the unattached volumes",
                description=(
                    "Snapshots the three unattached volumes for recovery, "
                    "then deletes them to stop the ongoing charge."
                ),
                requires_approval=True,
            ),
            ProposedAction(
                id="rightsize-instance-groups",
                title="Rightsize the two idle instance groups",
                description=(
                    "Steps both groups down one instance size and watches "
                    "CPU and latency for one week before any further cut."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.CODE_ANALYSIS: (
        "The change touches the request handler and its tests. Complexity "
        "is concentrated in one 240-line function with three nested "
        "conditionals; the rest of the diff is mechanical. No public API "
        "surface changes.",
        [
            ProposedAction(
                id="extract-handler-function",
                title="Extract the nested handler logic into a named function",
                description=(
                    "Splits the 240-line function at the validation "
                    "boundary so each branch becomes independently testable."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.SECURITY_SCANNING: (
        "One high-severity dependency vulnerability with a published fix, "
        "and one secret-shaped string in a test fixture. The vulnerable "
        "package is reachable from the public API; the fixture secret "
        "matches a revoked test key pattern but should still be removed.",
        [
            ProposedAction(
                id="upgrade-vulnerable-dependency",
                title="Upgrade the vulnerable dependency to the fixed release",
                description=(
                    "Bumps the package to the first patched version and "
                    "re-runs the full test suite before merge."
                ),
                requires_approval=True,
            ),
            ProposedAction(
                id="rotate-fixture-secret",
                title="Remove and rotate the fixture secret",
                description=(
                    "Replaces the hard-coded value with a generated test "
                    "credential and rotates the original key."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.CONTAINER_ORCHESTRATION: (
        "Two pods are crash-looping on OOM kills: memory limits sit below "
        "the working set the service reaches under normal load. The node "
        "pool itself is healthy and has headroom for a limit increase.",
        [
            ProposedAction(
                id="raise-memory-limits",
                title="Raise memory requests and limits for the crash-looping pods",
                description=(
                    "Sets requests from observed p95 usage and limits 50% "
                    "above it, then watches restart counts for 24 hours."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.PERFORMANCE_MONITORING: (
        "p95 latency doubled after the last deploy, driven by one "
        "endpoint whose database queries grew from 3 to 41 per request — "
        "the classic shape of an N+1 introduced in the new code path.",
        [
            ProposedAction(
                id="add-eager-loading",
                title="Eager-load the related records in the slow endpoint",
                description=(
                    "Replaces per-row queries with one batched fetch and "
                    "verifies p95 returns to the pre-deploy baseline."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.LOAD_TESTING: (
        "The service holds target latency up to roughly 800 requests per "
        "second, then queues at the database connection pool. CPU and "
        "memory still have headroom at the knee of the curve; the pool "
        "is the first bottleneck.",
        [
            ProposedAction(
                id="raise-connection-pool",
                title="Raise the database connection pool and re-run the ramp",
                description=(
                    "Increases the pool size in staging and repeats the "
                    "same ramp to find the next bottleneck."
                ),
                requires_approval=True,
            ),
        ],
    ),
    AgentDomain.INCIDENT_RESPONSE: (
        "Error rate spiked five minutes after the latest deploy and is "
        "concentrated in the changed service. Traffic and dependencies "
        "look normal, which points at the release rather than the "
        "platform. Rollback is the fastest mitigation.",
        [
            ProposedAction(
                id="rollback-latest-deploy",
                title="Roll back the latest deploy",
                description=(
                    "Returns the service to the previous known-good "
                    "release and watches error rate for recovery."
                ),
                requires_approval=True,
            ),
            ProposedAction(
                id="open-incident-timeline",
                title="Open an incident timeline with the deploy marker",
                description=(
                    "Records the deploy, the error-rate spike and the "
                    "rollback decision for the post-incident review."
                ),
                requires_approval=True,
            ),
        ],
    ),
}


def replay_turn(domain: AgentDomain, prompt: str) -> tuple[LlmTurnDraft, TokenUsage]:
    summary, actions = _FIXTURES[domain]
    # A short prompt fingerprint keeps runs distinguishable in history
    # while staying fully deterministic for identical input.
    fingerprint = hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:8]
    draft = LlmTurnDraft(
        summary=f"{summary} (replay fixture {domain.value}:{fingerprint})",
        proposed_actions=[action.model_copy(deep=True) for action in actions],
    )
    usage = TokenUsage(
        input_tokens=max(1, len(prompt.split())),
        output_tokens=max(1, len(draft.summary.split())),
    )
    return draft, usage
