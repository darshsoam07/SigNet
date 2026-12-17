"use client";

import type { AgentDomain, AgentTurn, RunStatus } from "@signet/contracts";
import gsap from "gsap";
import { Lock, RefreshCw, Terminal } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ApprovalDrawer } from "@/components/approval/ApprovalDrawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import {
  MorphingActionButton,
  type MorphState,
} from "@/components/ui/morphing-action-button";
import { StatusPicker, type StatusFilter } from "@/components/ui/status-picker";
import { StepIndicator } from "@/components/ui/step-indicator";
import {
  ApiError,
  getRun,
  listRuns,
  startRun,
  type RunEvent,
  type RunRecord,
} from "@/lib/api";
import { DOMAIN_META, STATUS_LABEL, type SceneStatus } from "@/lib/domains";
import { useRunStream } from "@/lib/use-run-stream";
import { cn, hexDigest } from "@/lib/utils";

interface RunConsoleProps {
  domain: AgentDomain;
  onStatusChange: (status: SceneStatus) => void;
  onDomainChange: (domain: AgentDomain) => void;
}

function morphState(status: SceneStatus, starting: boolean): MorphState {
  if (starting || status === "queued" || status === "running") return "running";
  if (status === "awaiting_approval") return "awaiting";
  if (status === "done") return "done";
  if (status === "failed") return "failed";
  return "idle";
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function RunConsole({
  domain,
  onStatusChange,
  onDomainChange,
}: RunConsoleProps) {
  const meta = DOMAIN_META[domain];
  const [promptState, setPromptState] = useState({
    domain,
    prompt: meta.samplePrompt,
  });
  if (promptState.domain !== domain) {
    // Agent switched: reset to that specialist's sample prompt.
    setPromptState({ domain, prompt: DOMAIN_META[domain].samplePrompt });
  }
  const prompt = promptState.prompt;
  const setPrompt = (value: string) =>
    setPromptState({ domain, prompt: value });
  const [runId, setRunId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RunRecord[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const autoOpenedFor = useRef<string | null>(null);

  const stream = useRunStream(runId);
  const liveStatus: SceneStatus = stream.status ?? "idle";
  const turn: AgentTurn | null =
    stream.turn ?? selectedRun?.turns[selectedRun.turns.length - 1] ?? null;
  const events: RunEvent[] = useMemo(
    () =>
      stream.events.length > 0 ? stream.events : (selectedRun?.events ?? []),
    [stream.events, selectedRun],
  );

  useEffect(() => {
    onStatusChange(selectedRun && !runId ? selectedRun.status : liveStatus);
  }, [liveStatus, onStatusChange, runId, selectedRun]);

  const refreshHistory = useCallback(async (filter: StatusFilter) => {
    try {
      const runs = await listRuns({
        status: filter === "all" ? undefined : filter,
        limit: 50,
      });
      setHistory(runs);
      setHistoryError(null);
    } catch (err) {
      setHistoryError(
        err instanceof ApiError ? err.message : "Could not load run history.",
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listRuns({
      status: statusFilter === "all" ? undefined : statusFilter,
      limit: 50,
    })
      .then((runs) => {
        if (!cancelled) {
          setHistory(runs);
          setHistoryError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHistoryError(
            err instanceof ApiError
              ? err.message
              : "Could not load run history.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter]);

  // Refresh history once a live run settles.
  const settledRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      runId &&
      stream.status &&
      stream.status !== "queued" &&
      stream.status !== "running" &&
      settledRef.current !== runId
    ) {
      settledRef.current = runId;
      void refreshHistory(statusFilter);
    }
  }, [refreshHistory, runId, statusFilter, stream.status]);

  const handleStart = async () => {
    setStarting(true);
    setError(null);
    setSelectedRun(null);
    settledRef.current = null;
    try {
      const created = await startRun({ prompt, domain, wait: false });
      setRunId(created.runId);
      onStatusChange(created.status);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the run.");
      onStatusChange("failed");
    } finally {
      setStarting(false);
    }
  };

  const handleSelectRun = async (row: RunRecord) => {
    setRunId(null);
    try {
      const full = await getRun(row.runId);
      setSelectedRun(full);
      onDomainChange(full.domain);
      onStatusChange(full.status);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the run.");
    }
  };

  // Animate incoming SSE log lines without layout thrashing:
  // transform/opacity only, on the newest line.
  const logRef = useRef<HTMLDivElement>(null);
  const animatedSeq = useRef(0);
  useLayoutEffect(() => {
    const container = logRef.current;
    const latest = events[events.length - 1];
    if (!container || !latest || latest.seq <= animatedSeq.current) return;
    animatedSeq.current = latest.seq;
    const line = container.querySelector<HTMLElement>(
      `[data-seq="${latest.seq}"]`,
    );
    if (line && !reducedMotion()) {
      gsap.fromTo(
        line,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.45, ease: "power3.out" },
      );
    }
    container.scrollTop = container.scrollHeight;
  }, [events]);

  // AgentTurn card + proposedActions entrance.
  const turnRef = useRef<HTMLDivElement>(null);
  const turnKey = turn ? `${turn.runId}:${turn.status}` : null;
  useLayoutEffect(() => {
    if (!turnRef.current || !turnKey || reducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".turn-card",
        { opacity: 0, y: 18, scale: 0.99 },
        { opacity: 1, y: 0, scale: 1, duration: 0.55, ease: "power3.out" },
      );
      gsap.fromTo(
        ".proposed-action",
        { opacity: 0, x: -14 },
        {
          opacity: 1,
          x: 0,
          duration: 0.45,
          stagger: 0.09,
          delay: 0.12,
          ease: "power3.out",
        },
      );
    }, turnRef);
    return () => ctx.revert();
  }, [turnKey]);

  const displayStatus: SceneStatus =
    selectedRun && !runId ? selectedRun.status : liveStatus;
  const approvalRunId =
    displayStatus === "awaiting_approval"
      ? (runId ?? selectedRun?.runId ?? null)
      : null;

  // Amber lock state: open the approval drawer once per blocked run.
  useEffect(() => {
    if (approvalRunId && autoOpenedFor.current !== approvalRunId) {
      autoOpenedFor.current = approvalRunId;
      setDrawerOpen(true);
    }
  }, [approvalRunId]);

  const handleDecision = useCallback(
    (status: RunStatus) => {
      onStatusChange(status);
      void refreshHistory(statusFilter);
      const decidedId = runId ?? selectedRun?.runId;
      if (decidedId) {
        getRun(decidedId)
          .then((full) => setSelectedRun(full))
          .catch(() => undefined);
      }
    },
    [onStatusChange, refreshHistory, runId, selectedRun, statusFilter],
  );

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-3">
            {meta.role}
            <Badge variant="outline">{domain}</Badge>
            <span className="font-mono text-[11px] font-normal text-muted-foreground">
              {hexDigest(domain)}
            </span>
          </CardTitle>
          <CardDescription>
            {meta.tagline} Read-only by default — proposed actions park in{" "}
            <span className="text-status-awaiting-approval">awaiting_approval</span>{" "}
            for a human.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-1.5" aria-label="Read-only tools">
            {meta.readTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-border bg-obsidian-800/70 px-2 py-1 font-mono text-[11px] text-muted-foreground"
              >
                {tool}
              </span>
            ))}
          </div>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Task for the specialist</span>
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              maxLength={8000}
              className="w-full resize-y rounded-lg border border-input bg-obsidian-900/80 px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder={`Describe the ${meta.label} problem…`}
            />
          </label>

          <div className="flex flex-wrap items-center gap-4">
            <MorphingActionButton
              state={morphState(displayStatus, starting)}
              idleLabel={`Run ${meta.label} agent`}
              onClick={handleStart}
              disabled={prompt.trim().length === 0}
            />
            <StepIndicator status={displayStatus} />
            {approvalRunId && (
              <Button
                variant="outline"
                onClick={() => setDrawerOpen(true)}
                className="border-status-awaiting-approval/60 text-status-awaiting-approval hover:bg-status-awaiting-approval/10"
              >
                <Lock aria-hidden="true" />
                Review approval
              </Button>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-status-failed/50 bg-status-failed/10 px-3.5 py-2.5 text-sm text-status-failed"
            >
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-primary" aria-hidden="true" />
            Live execution console
            <span className="ml-auto font-mono text-[11px] font-normal text-muted-foreground">
              {runId
                ? `${runId} · ${hexDigest(runId)} · sse ${stream.connection}`
                : selectedRun
                  ? `${selectedRun.runId} · ${hexDigest(selectedRun.runId)} · history`
                  : "no run selected"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Run event log"
            className="log-scroll h-56 overflow-y-auto rounded-lg border border-border bg-obsidian-950/90 p-4 font-mono text-[13px] leading-relaxed"
          >
            {events.length === 0 && (
              <p className="text-muted-foreground">
                <span className="text-primary">▸</span> Start a run to stream
                supervisor events here over SSE.
              </p>
            )}
            {events.map((event) => (
              <p key={event.seq} data-seq={event.seq} className="flex gap-3 py-0.5">
                <span className="shrink-0 text-muted-foreground">
                  {new Date(event.createdAt).toLocaleTimeString()}
                </span>
                <span
                  className={cn(
                    "shrink-0",
                    event.type === "run.failed" && "text-status-failed",
                    event.type === "run.awaiting_approval" &&
                      "text-status-awaiting-approval",
                    event.type === "run.done" && "text-status-done",
                    event.type === "agent.turn" && "text-primary",
                    event.type === "approval.approved" && "text-primary",
                    event.type === "approval.rejected" && "text-status-failed",
                    (event.type === "run.queued" || event.type === "run.started") &&
                      "text-status-running",
                  )}
                >
                  {event.type}
                </span>
                <span className="min-w-0 text-foreground/90">{event.message}</span>
              </p>
            ))}
          </div>
        </CardContent>
      </Card>

      {turn && (
        <div ref={turnRef}>
          <Card className="turn-card">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-3">
                Agent turn
                <Badge variant={turn.status}>{STATUS_LABEL[turn.status]}</Badge>
                <span className="font-mono text-[11px] font-normal text-muted-foreground">
                  {turn.runId} · {hexDigest(turn.runId)}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <p className="text-[15px] leading-relaxed text-foreground/95">
                {turn.summary}
              </p>
              {turn.proposedActions.length > 0 && (
                <ul className="grid gap-2.5" aria-label="Proposed actions">
                  {turn.proposedActions.map((action) => (
                    <li
                      key={action.id}
                      className="proposed-action glass-soft flex gap-3 rounded-lg px-4 py-3"
                    >
                      <Lock
                        className="mt-0.5 h-4 w-4 shrink-0 text-status-awaiting-approval"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {action.title}
                          <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground">
                            {action.id}
                          </span>
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {action.description}
                        </p>
                        <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-status-awaiting-approval">
                          {action.requiresApproval
                            ? "requires human approval"
                            : "no approval required"}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <ApprovalDrawer
        runId={approvalRunId ?? runId ?? selectedRun?.runId ?? null}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onDecision={handleDecision}
      />

      <section aria-label="Run history" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-base font-semibold">MongoDB run history</h3>
          <StatusPicker value={statusFilter} onChange={setStatusFilter} />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refreshHistory(statusFilter)}
            className="ml-auto"
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
        {historyError && (
          <p
            role="alert"
            className="rounded-lg border border-status-awaiting-approval/50 bg-status-awaiting-approval/10 px-3.5 py-2.5 text-sm text-status-awaiting-approval"
          >
            {historyError}
          </p>
        )}
        <DataTable<RunRecord>
          caption="Run history from MongoDB. Arrow keys move between runs, Enter loads a run."
          rows={history}
          rowKey={(row) => row.runId}
          selectedKey={selectedRun?.runId ?? runId}
          onRowSelect={handleSelectRun}
          emptyMessage="No runs yet. Start one above — it will be persisted in MongoDB and appear here."
          columns={[
            {
              key: "run",
              header: "Run",
              render: (row) => (
                <span className="font-mono text-xs">
                  {row.runId}
                  <span className="block text-[11px] text-muted-foreground">
                    {hexDigest(row.runId)}
                  </span>
                </span>
              ),
            },
            {
              key: "domain",
              header: "Agent",
              render: (row) => (
                <span>
                  {DOMAIN_META[row.domain].label}
                  <span className="block font-mono text-[11px] text-muted-foreground">
                    {row.domain}
                  </span>
                </span>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (row) => (
                <Badge variant={row.status}>{STATUS_LABEL[row.status]}</Badge>
              ),
            },
            {
              key: "prompt",
              header: "Prompt",
              className: "max-w-xs",
              render: (row) => (
                <span className="line-clamp-2 text-muted-foreground">
                  {row.prompt}
                </span>
              ),
            },
            {
              key: "model",
              header: "Provider / model",
              render: (row) => (
                <span className="font-mono text-xs text-muted-foreground">
                  {row.provider}
                  <span className="block">{row.model}</span>
                </span>
              ),
            },
            {
              key: "created",
              header: "Created",
              render: (row) => (
                <span className="whitespace-nowrap text-muted-foreground">
                  {new Date(row.createdAt).toLocaleString()}
                </span>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
