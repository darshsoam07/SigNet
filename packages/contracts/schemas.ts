/**
 * Shared contracts for the Signet.
 *
 * This file and `schemas.py` in the same directory define identical
 * contracts for the web app (TypeScript) and the orchestrator (Python).
 * Any change here must be mirrored in `schemas.py` in the same commit;
 * `scripts/check_contract_parity.py` fails when the two drift apart.
 */

/** The eight specialist agent domains. Wire values are snake_case. */
export const AGENT_DOMAINS = [
  "ci_cd",
  "cloud_infra",
  "code_analysis",
  "security_scanning",
  "container_orchestration",
  "performance_monitoring",
  "load_testing",
  "incident_response",
] as const;

export type AgentDomain = (typeof AGENT_DOMAINS)[number];

/**
 * Lifecycle of one agent run.
 *
 * `awaiting_approval` is the human gate: a run that proposes mutating
 * actions parks there until a person approves or rejects them. No run
 * moves from `awaiting_approval` to `done` on its own.
 */
export const RUN_STATUSES = [
  "queued",
  "running",
  "awaiting_approval",
  "done",
  "failed",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

/**
 * One action an agent proposes for a run. Actions are proposals, never
 * executions: `requiresApproval` marks the ones a human must approve
 * before anything is applied.
 */
export interface ProposedAction {
  /** Stable identifier for the action within its run. */
  id: string;
  /** Short imperative title, e.g. "Roll back the failing deployment". */
  title: string;
  /** What the action does and why the agent proposes it. */
  description: string;
  /** True when a human must approve before this action may be applied. */
  requiresApproval: boolean;
}

/**
 * One turn of agent output for a run: which specialist spoke, where the
 * run stands, a human-readable summary, and the actions it proposes.
 */
export interface AgentTurn {
  /** Identifier of the run this turn belongs to. */
  runId: string;
  /** Specialist domain that produced this turn. */
  domain: AgentDomain;
  /** Run status after this turn. */
  status: RunStatus;
  /** Human-readable summary of the turn. */
  summary: string;
  /** Actions proposed by this turn; empty when none are proposed. */
  proposedActions: ProposedAction[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isAgentDomain(value: unknown): value is AgentDomain {
  return (
    typeof value === "string" &&
    (AGENT_DOMAINS as readonly string[]).includes(value)
  );
}

export function isRunStatus(value: unknown): value is RunStatus {
  return (
    typeof value === "string" &&
    (RUN_STATUSES as readonly string[]).includes(value)
  );
}

export function isProposedAction(value: unknown): value is ProposedAction {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const action = value as Record<string, unknown>;
  return (
    isNonEmptyString(action.id) &&
    isNonEmptyString(action.title) &&
    isNonEmptyString(action.description) &&
    typeof action.requiresApproval === "boolean"
  );
}

export function isAgentTurn(value: unknown): value is AgentTurn {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const turn = value as Record<string, unknown>;
  return (
    isNonEmptyString(turn.runId) &&
    isAgentDomain(turn.domain) &&
    isRunStatus(turn.status) &&
    isNonEmptyString(turn.summary) &&
    Array.isArray(turn.proposedActions) &&
    turn.proposedActions.every(isProposedAction)
  );
}
