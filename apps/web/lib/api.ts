import {
  isAgentTurn,
  type AgentDomain,
  type AgentTurn,
  type RunStatus,
} from "@signet/contracts";

/**
 * Typed client for the Slice 2 FastAPI orchestrator.
 * Endpoints are exactly those shipped in services/orchestrator/app/main.py.
 */

const BASE_URL = (
  process.env.NEXT_PUBLIC_ORCHESTRATOR_URL?.trim() || "/api/orchestrator"
).replace(/\/$/, "");

export type RunEventType =
  | "run.queued"
  | "run.started"
  | "agent.turn"
  | "run.awaiting_approval"
  | "approval.approved"
  | "approval.rejected"
  | "run.done"
  | "run.failed";

export const RUN_EVENT_TYPES: RunEventType[] = [
  "run.queued",
  "run.started",
  "agent.turn",
  "run.awaiting_approval",
  "approval.approved",
  "approval.rejected",
  "run.done",
  "run.failed",
];

// awaiting_approval and approval.* are not terminal: the stream stays
// open so the decision and its outcome arrive live.
export const TERMINAL_EVENT_TYPES: ReadonlySet<RunEventType> = new Set([
  "run.done",
  "run.failed",
]);

export interface RunEvent {
  runId: string;
  seq: number;
  type: RunEventType;
  domain: AgentDomain;
  status: RunStatus;
  message: string;
  turn: AgentTurn | null;
  dryRun: DryRunDiff | null;
  createdAt: string;
}

export type MutationKind =
  | "pull_request"
  | "workload_scaling"
  | "infrastructure_change"
  | "code_change"
  | "security_change"
  | "configuration_change"
  | "proposed_change";

export interface DryRunAction {
  actionId: string;
  kind: MutationKind;
  title: string;
  description: string;
  changes: string[];
}

export interface DryRunDiff {
  runId: string;
  domain: AgentDomain;
  actions: DryRunAction[];
  diffText: string;
  digest: string;
  signature: string;
  algorithm: string;
  generatedAt: string;
}

export interface ApprovalDecision {
  decisionId: string;
  runId: string;
  domain: AgentDomain;
  decision: "approved" | "rejected";
  decidedBy: string;
  role: string;
  note: string;
  dryRunDigest: string;
  signatureValid: boolean;
  createdAt: string;
}

export interface ApprovalView {
  runId: string;
  domain: AgentDomain;
  status: RunStatus;
  dryRun: DryRunDiff | null;
  signatureValid: boolean;
  decision: ApprovalDecision | null;
}

export type ActorRole = "viewer" | "operator" | "admin";

export interface DecisionResponse {
  runId: string;
  domain: AgentDomain;
  status: RunStatus;
  decision: ApprovalDecision | null;
  turn: AgentTurn;
  dryRun: DryRunDiff | null;
}

export interface RunRecord {
  runId: string;
  domain: AgentDomain;
  status: RunStatus;
  prompt: string;
  requestedBy: string;
  llmMode: string;
  provider: string;
  model: string;
  turns: AgentTurn[];
  dryRun: DryRunDiff | null;
  approval: ApprovalDecision | null;
  events: RunEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface StartRunRequest {
  prompt: string;
  domain?: AgentDomain;
  requestedBy?: string;
  wait?: boolean;
}

export interface StartRunResponse {
  runId: string;
  domain: AgentDomain;
  status: RunStatus;
  turn: AgentTurn | null;
  dryRun: DryRunDiff | null;
}

export interface ReadyzResponse {
  status: "ready" | "not_ready";
  service: string;
  checks: { mongodb: string; redis: string };
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(
      0,
      `Orchestrator unreachable at ${BASE_URL}. Start it on port 8000 and retry.`,
    );
  }
  if (!response.ok) {
    let detail = `Request failed with HTTP ${response.status}`;
    try {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "detail" in body) {
        const raw = (body as { detail: unknown }).detail;
        detail =
          typeof raw === "string"
            ? raw
            : JSON.stringify(raw);
      }
    } catch {
      // Keep the status-based message.
    }
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as T;
}

export function startRun(payload: StartRunRequest): Promise<StartRunResponse> {
  return request<StartRunResponse>("/api/v1/runs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface ListRunsParams {
  domain?: AgentDomain;
  status?: RunStatus;
  limit?: number;
  offset?: number;
}

export async function listRuns(
  params: ListRunsParams = {},
): Promise<RunRecord[]> {
  const query = new URLSearchParams();
  if (params.domain) query.set("domain", params.domain);
  if (params.status) query.set("status", params.status);
  query.set("limit", String(params.limit ?? 50));
  query.set("offset", String(params.offset ?? 0));
  const body = await request<{ runs: RunRecord[] }>(
    `/api/v1/runs?${query.toString()}`,
  );
  return body.runs;
}

export function getRun(runId: string): Promise<RunRecord> {
  return request<RunRecord>(`/api/v1/runs/${encodeURIComponent(runId)}`);
}

export function runEventsUrl(runId: string, afterSeq = 0): string {
  const query = afterSeq > 0 ? `?afterSeq=${afterSeq}` : "";
  return `${BASE_URL}/api/v1/runs/${encodeURIComponent(runId)}/events${query}`;
}

export async function getReadyz(): Promise<ReadyzResponse> {
  // 200 (ready) and 503 (Mongo/Redis down) carry a ReadyzResponse payload.
  // Any other status (e.g. 502 from the proxy) means the orchestrator is down.
  const response = await fetch(`${BASE_URL}/readyz`, { cache: "no-store" });
  if (response.status !== 200 && response.status !== 503) {
    throw new ApiError(
      response.status,
      `Orchestrator unreachable (HTTP ${response.status})`,
    );
  }
  return (await response.json()) as ReadyzResponse;
}

/** Runtime-validate a turn arriving over SSE against the shared contract. */
export function parseRunEvent(raw: string): RunEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const event = parsed as RunEvent;
    if (event.turn !== null && !isAgentTurn(event.turn)) return null;
    return event;
  } catch {
    return null;
  }
}

export function getApproval(runId: string): Promise<ApprovalView> {
  return request<ApprovalView>(
    `/api/v1/runs/${encodeURIComponent(runId)}/approval`,
  );
}

export async function mintDevToken(
  actor: string,
  role: ActorRole,
): Promise<string> {
  const body = await request<{ token: string }>("/api/v1/auth/dev-token", {
    method: "POST",
    body: JSON.stringify({ actor, role }),
  });
  return body.token;
}

function decide(
  runId: string,
  decision: "approve" | "reject",
  token: string,
  note: string,
  expectedDigest?: string,
): Promise<DecisionResponse> {
  return request<DecisionResponse>(
    `/api/v1/runs/${encodeURIComponent(runId)}/${decision}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      // Pin the reviewed digest: backend 409s if the diff changed.
      body: JSON.stringify({ note, expectedDigest }),
    },
  );
}

export function approveRun(
  runId: string,
  token: string,
  note = "",
  expectedDigest?: string,
): Promise<DecisionResponse> {
  return decide(runId, "approve", token, note, expectedDigest);
}

export function rejectRun(
  runId: string,
  token: string,
  note = "",
  expectedDigest?: string,
): Promise<DecisionResponse> {
  return decide(runId, "reject", token, note, expectedDigest);
}
