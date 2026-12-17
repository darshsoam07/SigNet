import {
  AGENT_DOMAINS,
  RUN_STATUSES,
  isAgentDomain,
  isAgentTurn,
  isRunStatus,
} from "@signet/contracts";
import { describe, expect, it } from "vitest";

import { parseRunEvent, TERMINAL_EVENT_TYPES } from "@/lib/api";
import { DOMAIN_META } from "@/lib/domains";

describe("shared contracts", () => {
  it("defines exactly the 8 specialist domains", () => {
    expect(AGENT_DOMAINS).toHaveLength(8);
    expect(isAgentDomain("incident_response")).toBe(true);
    expect(isAgentDomain("billing")).toBe(false);
  });

  it("defines the 5 run statuses including the approval gate", () => {
    expect(RUN_STATUSES).toEqual([
      "queued",
      "running",
      "awaiting_approval",
      "done",
      "failed",
    ]);
    expect(isRunStatus("awaiting_approval")).toBe(true);
    expect(isRunStatus("cancelled")).toBe(false);
  });

  it("validates AgentTurn shape at runtime", () => {
    expect(
      isAgentTurn({
        runId: "run_1",
        domain: "ci_cd",
        status: "awaiting_approval",
        summary: "Fix the pipeline.",
        proposedActions: [
          {
            id: "a1",
            title: "Open a pull request",
            description: "Pins the action version.",
            requiresApproval: true,
          },
        ],
      }),
    ).toBe(true);
    expect(isAgentTurn({ runId: "run_1" })).toBe(false);
    expect(isAgentTurn(null)).toBe(false);
  });

  it("has UI metadata for every contract domain", () => {
    for (const domain of AGENT_DOMAINS) {
      expect(DOMAIN_META[domain].label.length).toBeGreaterThan(0);
      expect(DOMAIN_META[domain].samplePrompt.length).toBeGreaterThan(0);
    }
  });
});

describe("SSE event parsing", () => {
  it("parses an awaiting_approval frame with its signed dry-run", () => {
    const event = parseRunEvent(
      JSON.stringify({
        runId: "run_1",
        seq: 4,
        type: "run.awaiting_approval",
        domain: "ci_cd",
        status: "awaiting_approval",
        message: "halted",
        turn: null,
        dryRun: {
          runId: "run_1",
          domain: "ci_cd",
          actions: [],
          diffText: "+ proposed: fix",
          digest: "a".repeat(64),
          signature: "b".repeat(64),
          algorithm: "HMAC-SHA256",
          generatedAt: "2026-12-17T10:00:00Z",
        },
        createdAt: "2026-12-17T10:00:00Z",
      }),
    );
    expect(event?.type).toBe("run.awaiting_approval");
    expect(event?.dryRun?.digest).toHaveLength(64);
  });

  it("rejects malformed frames", () => {
    expect(parseRunEvent("not json")).toBeNull();
    expect(parseRunEvent(JSON.stringify({ type: "bogus" }))).toBeNull();
  });

  it("keeps awaiting_approval non-terminal so decisions stream live", () => {
    expect(TERMINAL_EVENT_TYPES.has("run.awaiting_approval")).toBe(false);
    expect(TERMINAL_EVENT_TYPES.has("run.done")).toBe(true);
    expect(TERMINAL_EVENT_TYPES.has("run.failed")).toBe(true);
  });
});
