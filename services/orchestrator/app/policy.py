"""Backend policy gate: mutating actions halt behind a signed dry-run.

Every proposed action is classified, rendered into a unified dry-run
diff, and signed with HMAC-SHA256 before the run parks in
``awaiting_approval``. Approval verifies the signature against the
stored diff, so what a human approves is byte-for-byte what was
generated — a tampered diff cannot be approved. Classification is
fail-closed: an unrecognised action is still gated as a proposed
change, never waved through.
"""

import hashlib
import hmac
import json
import re

from app.models import DryRunAction, DryRunDiff, MutationKind, utcnow
from packages.contracts.schemas import AgentDomain, ProposedAction

_KIND_PATTERNS: list[tuple[MutationKind, re.Pattern[str]]] = [
    (
        MutationKind.PULL_REQUEST,
        re.compile(
            r"\b(pull request|open(?:ing)? a pr|create (?:a )?pr|merge)\b",
            re.IGNORECASE,
        ),
    ),
    (
        MutationKind.WORKLOAD_SCALING,
        re.compile(
            r"\b(scale|scaling|replicas?|rightsize|resize|raise .*limits?|"
            r"memory requests|connection pool|instance (?:size|groups?))\b",
            re.IGNORECASE,
        ),
    ),
    (
        MutationKind.INFRASTRUCTURE_CHANGE,
        re.compile(
            r"\b(terraform|infrastructure|snapshot|delete .*volumes?|"
            r"rollback|roll back|deploy|provision|decommission)\b",
            re.IGNORECASE,
        ),
    ),
    (
        MutationKind.SECURITY_CHANGE,
        re.compile(
            r"\b(rotate|revoke|secret|credential|vulnerab|upgrade .*dependenc|"
            r"quarantine)\b",
            re.IGNORECASE,
        ),
    ),
    (
        MutationKind.CODE_CHANGE,
        re.compile(
            r"\b(refactor|extract|eager-load|code change|patch|fix .*code|"
            r"re-?run .*jobs?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        MutationKind.CONFIGURATION_CHANGE,
        re.compile(
            r"\b(config|setting|threshold|policy|flag|limit)\b", re.IGNORECASE
        ),
    ),
]

_KIND_TARGET: dict[MutationKind, str] = {
    MutationKind.PULL_REQUEST: "repository/pull-request",
    MutationKind.WORKLOAD_SCALING: "workload/scaling",
    MutationKind.INFRASTRUCTURE_CHANGE: "infrastructure/state",
    MutationKind.CODE_CHANGE: "repository/code",
    MutationKind.SECURITY_CHANGE: "security/posture",
    MutationKind.CONFIGURATION_CHANGE: "configuration/runtime",
    MutationKind.PROPOSED_CHANGE: "platform/state",
}


def classify_action(action: ProposedAction) -> MutationKind:
    text = f"{action.id} {action.title} {action.description}"
    for kind, pattern in _KIND_PATTERNS:
        if pattern.search(text):
            return kind
    return MutationKind.PROPOSED_CHANGE


def _canonical_payload(
    run_id: str, domain: AgentDomain, actions: list[DryRunAction], diff_text: str
) -> bytes:
    payload = {
        "runId": run_id,
        "domain": domain.value,
        "actions": [action.model_dump(by_alias=True) for action in actions],
        "diffText": diff_text,
    }
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()


def build_dry_run(
    *,
    run_id: str,
    domain: AgentDomain,
    actions: list[ProposedAction],
    signing_secret: str,
) -> DryRunDiff:
    dry_actions: list[DryRunAction] = []
    diff_lines: list[str] = [
        f"--- a/{domain.value}/current-state",
        f"+++ b/{domain.value}/proposed-state",
        f"@@ run {run_id} · {len(actions)} mutating action(s) · dry-run only @@",
    ]
    for action in actions:
        kind = classify_action(action)
        target = _KIND_TARGET[kind]
        changes = [
            f"[{kind.value}] {action.title}",
            action.description,
            "execution: halted pending human approval",
        ]
        dry_actions.append(
            DryRunAction(
                action_id=action.id,
                kind=kind,
                title=action.title,
                description=action.description,
                changes=changes,
            )
        )
        diff_lines.append(f"@@ action {action.id} · {kind.value} · {target} @@")
        diff_lines.append(f"- current: unchanged ({target})")
        diff_lines.append(f"+ proposed: {action.title}")
        diff_lines.append(f"+ rationale: {action.description}")
        diff_lines.append("+ gate: requiresApproval=true")

    diff_text = "\n".join(diff_lines)
    canonical = _canonical_payload(run_id, domain, dry_actions, diff_text)
    digest = hashlib.sha256(canonical).hexdigest()
    signature = hmac.new(
        signing_secret.encode(), canonical, hashlib.sha256
    ).hexdigest()
    return DryRunDiff(
        run_id=run_id,
        domain=domain,
        actions=dry_actions,
        diff_text=diff_text,
        digest=digest,
        signature=signature,
        generated_at=utcnow(),
    )


def verify_dry_run(dry_run: DryRunDiff, signing_secret: str) -> bool:
    """Constant-time verification of digest and HMAC signature."""
    canonical = _canonical_payload(
        dry_run.run_id, dry_run.domain, dry_run.actions, dry_run.diff_text
    )
    expected_digest = hashlib.sha256(canonical).hexdigest()
    expected_signature = hmac.new(
        signing_secret.encode(), canonical, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(
        expected_digest, dry_run.digest
    ) and hmac.compare_digest(expected_signature, dry_run.signature)
