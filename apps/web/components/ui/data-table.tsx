"use client";

import * as React from "react";
import type { RunStatus } from "@signet/contracts";
import { motion } from "motion/react";

import type { RunRecord } from "@/lib/api";
import { DOMAIN_META, STATUS_LABEL } from "@/lib/domains";
import { StatusPicker } from "@/components/ui/status-picker";

export interface DataTableProps {
  runs: RunRecord[];
  selectedRunId?: string | null;
  statusFilter: RunStatus | "all";
  onStatusFilterChange: (next: RunStatus | "all") => void;
  onSelectRun: (run: RunRecord) => void;
}

const STATUS_RAIL: Record<RunStatus, string> = {
  queued: "bg-slate-400",
  running: "bg-indigo-400 shadow-[0_0_12px_rgba(129,140,248,0.9)]",
  awaiting_approval: "bg-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.95)]",
  done: "bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.85)]",
  failed: "bg-rose-500 shadow-[0_0_12px_rgba(251,113,133,0.85)]",
};

function RunStatusBadge({ status }: { status: RunStatus }) {
  if (status === "awaiting_approval") {
    return (
      <span className="badge-amber-shimmer inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
        {STATUS_LABEL[status]}
      </span>
    );
  }

  const styles: Record<Exclude<RunStatus, "awaiting_approval">, string> = {
    queued: "border-slate-700 bg-slate-900/80 text-slate-300",
    running: "border-indigo-400/40 bg-indigo-500/15 text-indigo-200",
    done: "border-cyan-400/35 bg-cyan-500/12 text-cyan-200",
    failed: "border-rose-500/40 bg-rose-950/60 text-rose-200",
  };

  return (
    <span
      className={[
        "inline-flex items-center rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest",
        styles[status],
      ].join(" ")}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function formatCreatedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function DataTable({
  runs,
  selectedRunId,
  statusFilter,
  onStatusFilterChange,
  onSelectRun,
}: DataTableProps) {
  const filteredRuns = React.useMemo(
    () =>
      statusFilter === "all"
        ? runs
        : runs.filter((run) => run.status === statusFilter),
    [runs, statusFilter],
  );

  return (
    <section
      aria-label="MongoDB Run History"
      className="obsidian-glass rounded-2xl p-5 sm:p-6"
    >
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-400">
            MongoDB Telemetry Ledger
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-100">
            Living Run History
          </h2>
        </div>

        <StatusPicker value={statusFilter} onChange={onStatusFilterChange} />
      </div>

      <div className="hidden grid-cols-[126px_138px_1fr_175px_88px] gap-4 px-4 pb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500 md:grid">
        <span>Run ID</span>
        <span>Specialist</span>
        <span>Prompt</span>
        <span>Gate Status</span>
        <span className="text-right">Time</span>
      </div>

      <div className="space-y-2.5" style={{ perspective: 1000 }}>
        {filteredRuns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800/90 bg-slate-950/50 px-6 py-10 text-center text-sm text-slate-500">
            No matching runs in MongoDB yet. Dispatch a specialist above to stream telemetry.
          </div>
        ) : (
          filteredRuns.map((run) => {
            const meta = DOMAIN_META[run.domain];
            const isSelected = run.runId === selectedRunId;

            return (
              <motion.button
                key={run.runId}
                type="button"
                onClick={() => onSelectRun(run)}
                whileHover={{ y: -2, scale: 1.004 }}
                whileTap={{ scale: 0.996 }}
                transition={{ type: "spring", stiffness: 420, damping: 30 }}
                className={[
                  "group relative grid w-full grid-cols-1 items-center gap-3 overflow-hidden rounded-xl border px-4 py-3.5 text-left transition-all md:grid-cols-[126px_138px_1fr_175px_88px]",
                  isSelected
                    ? "border-cyan-400/50 bg-slate-900/90 shadow-[0_14px_34px_-16px_rgba(34,211,238,0.45)]"
                    : "border-slate-800/75 bg-slate-950/65 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] hover:border-slate-700 hover:bg-slate-900/80 hover:shadow-[0_18px_36px_-18px_rgba(0,0,0,0.85)]",
                ].join(" ")}
              >
                {/* Left-edge illuminated status bar */}
                <span
                  aria-hidden="true"
                  className={[
                    "absolute inset-y-2 left-0 w-[3px] rounded-r-full opacity-55 transition-all duration-200 group-hover:inset-y-0 group-hover:w-[4px] group-hover:opacity-100",
                    STATUS_RAIL[run.status],
                  ].join(" ")}
                />

                <span className="truncate font-mono text-xs font-medium text-cyan-300/90">
                  {run.runId}
                </span>

                <span
                  className="truncate font-mono text-xs font-medium"
                  style={{ color: meta.accent }}
                >
                  {meta.label}
                </span>

                <span className="truncate text-sm text-slate-200 group-hover:text-white">
                  {run.prompt}
                </span>

                <div className="flex items-center">
                  <RunStatusBadge status={run.status} />
                </div>

                <span className="font-mono text-[11px] text-slate-400 md:text-right">
                  {formatCreatedAt(run.createdAt)}
                </span>
              </motion.button>
            );
          })
        )}
      </div>
    </section>
  );
}
