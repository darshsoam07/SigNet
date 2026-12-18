"use client";

import * as React from "react";
import type { AgentDomain, RunStatus } from "@signet/contracts";
import { AnimatePresence, motion } from "motion/react";

import type { RunEvent } from "@/lib/api";
import type { StreamConnection } from "@/lib/use-run-stream";
import { DOMAIN_META, STATUS_LABEL } from "@/lib/domains";
import { OdometerCounter } from "@/components/ui/odometer-counter";
import { HoldApproveButton } from "@/components/ui/hold-approve-button";
import { StepIndicator } from "@/components/ui/step-indicator";

export interface RunMetricsCounts {
  queued: number;
  running: number;
  awaiting_approval: number;
  done: number;
}

export interface RunConsoleProps {
  domain: AgentDomain;
  runId: string | null;
  status: RunStatus | null;
  connection: StreamConnection;
  events: RunEvent[];
  metrics: RunMetricsCounts;
  errorMessage?: string | null;
  onQuickApprove?: (runId: string) => Promise<void>;
  onQuickReject?: (runId: string) => Promise<void>;
  onInspectRun?: (runId: string) => void;
}

const TOOL_REGEX = /\b([a-z0-9_]+\.[a-z0-9_]+)\b/g;

function highlightTools(text: string): React.ReactNode {
  const parts = text.split(TOOL_REGEX);
  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      const [ns, fn] = part.split(".");
      return (
        <span
          key={`${idx}-${part}`}
          className="rounded bg-cyan-500/12 px-1 py-0.5 font-semibold"
        >
          <span className="text-cyan-400">{ns}</span>
          <span className="text-slate-500">.</span>
          <span className="text-sky-200">{fn}</span>
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || "--:--:--";
  return d.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function RunConsole({
  domain,
  runId,
  status,
  connection,
  events,
  metrics,
  errorMessage,
  onQuickApprove,
  onQuickReject,
  onInspectRun,
}: RunConsoleProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const feedEndRef = React.useRef<HTMLDivElement | null>(null);
  const [rejecting, setRejecting] = React.useState(false);

  const meta = DOMAIN_META[domain];

  React.useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [events.length]);

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    containerRef.current?.style.setProperty("--mx", `${x.toFixed(1)}%`);
    containerRef.current?.style.setProperty("--my", `${y.toFixed(1)}%`);
  };

  const isStreaming =
    connection === "connecting" ||
    connection === "open" ||
    status === "queued" ||
    status === "running";

  return (
    <motion.section
      ref={containerRef}
      layout
      transition={{ layout: { type: "spring", stiffness: 260, damping: 28 } }}
      onMouseMove={handleMouseMove}
      aria-label="Live execution console"
      className="obsidian-glass spotlight-surface rounded-2xl p-5 sm:p-6"
    >
      {/* Header + Rolling Odometer Metrics */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-400">
              Live Execution Console
            </span>
            {runId && (
              <span className="rounded-md border border-slate-700/80 bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {runId}
              </span>
            )}
          </div>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-100">
            {meta.role} — SSE Stream
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {meta.readTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-slate-800 bg-slate-950/80 px-2 py-0.5 font-mono text-[10px] text-cyan-300/90"
              >
                {tool}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <OdometerCounter label="Queued" value={metrics.queued} tone="slate" />
          <OdometerCounter label="Running" value={metrics.running} tone="cyan" />
          <OdometerCounter
            label="Awaiting approval"
            value={metrics.awaiting_approval}
            tone="amber"
          />
          <OdometerCounter label="Done" value={metrics.done} tone="emerald" />
        </div>
      </div>

      {/* Existing StepIndicator integrated cleanly */}
      {status && (
        <div className="mt-4">
          <StepIndicator status={status} />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 font-mono text-xs text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {/* Obsidian Terminal Pane */}
      <motion.div
        layout
        className="mt-5 overflow-hidden rounded-xl border border-slate-800/90 bg-[#020612]/90 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)]"
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950/80 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-500/80" />
            <span className="ml-2 font-mono text-[11px] text-slate-400">
              {runId ? `/api/v1/runs/${runId}/events` : "signet://sse/idle"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {status === "awaiting_approval" ? (
              <span className="badge-amber-shimmer rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest">
                {STATUS_LABEL[status]}
              </span>
            ) : (
              <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-cyan-300">
                {status ? STATUS_LABEL[status] : connection}
              </span>
            )}
          </div>
        </div>

        <motion.div
          layout
          className="max-h-[420px] min-h-[168px] space-y-2 overflow-y-auto px-4 py-4 font-mono text-xs"
        >
          {events.length === 0 ? (
            <div className="flex h-32 flex-col items-center justify-center text-center text-slate-500">
              <p className="font-mono text-xs text-slate-400">
                Standing by for supervisor dispatch
                <span className="terminal-caret ml-1.5" aria-hidden="true" />
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Read-only probes ({meta.readTools.join(", ")}) and signed dry-run diffs stream live.
              </p>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {events.map((evt) => (
                <motion.div
                  key={`${evt.runId}-${evt.seq}`}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 360, damping: 28 }}
                  className="grid grid-cols-[66px_142px_1fr] items-baseline gap-2.5 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-slate-800/80 hover:bg-slate-900/55"
                >
                  <span className="text-[10px] text-slate-500">
                    {formatTime(evt.createdAt)}
                  </span>
                  <span
                    className={[
                      "truncate rounded px-1.5 py-0.5 text-center text-[10px] uppercase tracking-wider",
                      evt.type === "run.awaiting_approval"
                        ? "bg-amber-500/15 text-amber-300"
                        : evt.type === "run.failed" ||
                            evt.type === "approval.rejected"
                          ? "bg-rose-500/15 text-rose-300"
                          : evt.type === "run.done" ||
                              evt.type === "approval.approved"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-cyan-500/12 text-cyan-300",
                    ].join(" ")}
                  >
                    {evt.type}
                  </span>
                  <div className="min-w-0 break-words text-slate-200">
                    {highlightTools(evt.message)}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          )}

          {isStreaming && events.length > 0 && (
            <div className="flex items-center gap-2 px-2 pt-1 text-[11px] text-cyan-300/80">
              <span>streaming SSE events</span>
              <span className="terminal-caret" aria-hidden="true" />
            </div>
          )}
          <div ref={feedEndRef} />
        </motion.div>

        {/* Inline Tactile Human Approval Gate */}
        <AnimatePresence>
          {status === "awaiting_approval" && runId && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 28 }}
              className="border-t border-amber-500/25 bg-gradient-to-r from-amber-950/35 via-slate-950/90 to-slate-950/90 px-4 py-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-amber-300">
                    Human Approval Gate Locked
                  </p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Signed dry-run diff ready. Inspect the full plan or press and hold to authorize execution.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {onInspectRun && (
                    <button
                      type="button"
                      onClick={() => onInspectRun(runId)}
                      className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-cyan-200"
                    >
                      Inspect Diff
                    </button>
                  )}

                  {onQuickReject && (
                    <button
                      type="button"
                      disabled={rejecting}
                      onClick={async () => {
                        setRejecting(true);
                        try {
                          await onQuickReject(runId);
                        } finally {
                          setRejecting(false);
                        }
                      }}
                      className="rounded-xl border border-rose-500/35 bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-200 transition hover:border-rose-400/70 hover:bg-rose-950/50 disabled:opacity-50"
                    >
                      {rejecting ? "Rejecting…" : "Reject"}
                    </button>
                  )}

                  {onQuickApprove && (
                    <HoldApproveButton
                      label="Press & Hold to Approve"
                      onConfirm={() => onQuickApprove(runId)}
                    />
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.section>
  );
}
