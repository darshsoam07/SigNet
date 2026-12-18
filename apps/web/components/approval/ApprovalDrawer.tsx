"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";

import {
  approveRun,
  getApproval,
  mintDevToken,
  rejectRun,
  type ActorRole,
  type ApprovalView,
  type RunRecord,
} from "@/lib/api";
import { DOMAIN_META, STATUS_LABEL } from "@/lib/domains";
import { HoldApproveButton } from "@/components/ui/hold-approve-button";

export interface ApprovalDrawerProps {
  run: RunRecord | null;
  open: boolean;
  onClose: () => void;
  onDecisionCommitted: (runId: string) => Promise<void> | void;
}

function DiffViewer({ diffText }: { diffText: string }) {
  const lines = diffText.split("\n");
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-[#020612] font-mono text-xs leading-relaxed">
      {lines.map((line, index) => {
        const isAdd = line.startsWith("+") && !line.startsWith("+++");
        const isRemove = line.startsWith("-") && !line.startsWith("---");
        const isHunk = line.startsWith("@@");
        return (
          <div
            key={`${index}-${line.slice(0, 12)}`}
            className={[
              "grid grid-cols-[36px_1fr] px-3 py-0.5",
              isAdd
                ? "bg-emerald-500/12 text-emerald-300"
                : isRemove
                  ? "bg-rose-500/12 text-rose-300"
                  : isHunk
                    ? "bg-cyan-500/10 text-cyan-300"
                    : "text-slate-400",
            ].join(" ")}
          >
            <span className="select-none text-[10px] text-slate-600">
              {index + 1}
            </span>
            <span className="whitespace-pre">{line || " "}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ApprovalDrawer({
  run,
  open,
  onClose,
  onDecisionCommitted,
}: ApprovalDrawerProps) {
  const [approvalView, setApprovalView] = React.useState<ApprovalView | null>(
    null,
  );
  const [loadedRunId, setLoadedRunId] = React.useState<string | null>(null);
  const [role, setRole] = React.useState<ActorRole>("operator");
  const [note, setNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const runId = open ? run?.runId ?? null : null;

  React.useEffect(() => {
    if (!runId) return;
    let cancelled = false;

    void getApproval(runId)
      .then((view) => {
        if (!cancelled) {
          setApprovalView(view);
          setLoadedRunId(runId);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setApprovalView(null);
          setLoadedRunId(runId);
          setError(
            err instanceof Error ? err.message : "Failed to load approval payload",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [runId]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const activeApproval = loadedRunId === run?.runId ? approvalView : null;
  const dryRun = activeApproval?.dryRun ?? run?.dryRun ?? null;
  const status = activeApproval?.status ?? run?.status ?? "queued";
  const decision = activeApproval?.decision ?? run?.approval ?? null;
  const canDecide = status === "awaiting_approval" && role !== "viewer";

  const commitDecision = async (kind: "approve" | "reject") => {
    if (!run) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await mintDevToken(`signet-${role}`, role);
      if (kind === "approve") {
        await approveRun(run.runId, token, note.trim(), dryRun?.digest);
      } else {
        await rejectRun(run.runId, token, note.trim(), dryRun?.digest);
      }
      await onDecisionCommitted(run.runId);
      setNote("");
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : `Failed to ${kind} run`,
      );
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && run && (
        <>
          <motion.div
            key="inspector-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm"
          />

          <motion.aside
            key="inspector-panel"
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect run ${run.runId}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="obsidian-glass fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l border-slate-700/70 bg-[#040915]/95 shadow-[-24px_0_80px_rgba(0,0,0,0.85)]"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 px-6 py-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-400">
                    Run Inspector
                  </span>
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300 ring-1 ring-slate-700/80">
                    {run.runId}
                  </span>
                  {activeApproval && (
                    <span
                      className={[
                        "rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                        activeApproval.signatureValid
                          ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                          : "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30",
                      ].join(" ")}
                    >
                      {activeApproval.signatureValid
                        ? "HMAC Verified"
                        : "Signature Invalid"}
                    </span>
                  )}
                </div>
                <h3 className="mt-1.5 text-base font-semibold text-slate-100">
                  {DOMAIN_META[run.domain].label} — {run.prompt}
                </h3>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close inspector"
                className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 font-mono text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-100"
              >
                ESC
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 font-mono text-xs text-rose-200"
                >
                  {error}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                    Status
                  </span>
                  <p className="mt-1 font-mono text-xs uppercase text-amber-300">
                    {STATUS_LABEL[status]}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                    Provider / Mode
                  </span>
                  <p className="mt-1 truncate font-mono text-xs text-cyan-300">
                    {run.provider} ({run.llmMode})
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                    Digest Pin
                  </span>
                  <p className="mt-1 truncate font-mono text-xs text-slate-300">
                    {dryRun?.digest.slice(0, 14) ?? "Read-only"}
                  </p>
                </div>
              </div>

              {/* Proposed Actions */}
              {dryRun && dryRun.actions.length > 0 && (
                <div>
                  <h4 className="mb-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">
                    Proposed Action Plan ({dryRun.actions.length})
                  </h4>
                  <ol className="space-y-2.5">
                    {dryRun.actions.map((action, idx) => (
                      <li
                        key={action.actionId}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/65 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-100">
                            {idx + 1}. {action.title}
                          </span>
                          <span className="rounded bg-cyan-500/12 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                            {action.kind}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          {action.description}
                        </p>
                        {action.changes.length > 0 && (
                          <ul className="mt-2 space-y-1 border-t border-slate-800/70 pt-2 font-mono text-[11px] text-slate-300">
                            {action.changes.map((c, i) => (
                              <li key={i}>• {c}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Signed Diff */}
              <div>
                <h4 className="mb-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">
                  Dry-Run Diff
                </h4>
                {dryRun?.diffText ? (
                  <DiffViewer diffText={dryRun.diffText} />
                ) : (
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 font-mono text-xs text-slate-400">
                    No mutating diff attached to this run yet.
                  </div>
                )}
              </div>

              {/* Recorded Decision or Operator Controls */}
              {decision ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 font-mono text-xs">
                  <p className="text-slate-300">
                    Decision:{" "}
                    <span
                      className={
                        decision.decision === "approved"
                          ? "text-emerald-300"
                          : "text-rose-300"
                      }
                    >
                      {decision.decision.toUpperCase()}
                    </span>{" "}
                    by {decision.decidedBy} ({decision.role})
                  </p>
                  {decision.note && (
                    <p className="mt-1 text-slate-400">Note: {decision.note}</p>
                  )}
                </div>
              ) : (
                status === "awaiting_approval" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_1fr]">
                    <label className="flex flex-col gap-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      RBAC Role
                      <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as ActorRole)}
                        className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400/60 focus:outline-none"
                      >
                        <option value="operator">operator</option>
                        <option value="admin">admin</option>
                        <option value="viewer">viewer (blocked)</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      Audit Note (optional)
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Verified rollback target and blast radius"
                        className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/60 focus:outline-none"
                      />
                    </label>
                  </div>
                )
              )}
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 bg-slate-950/90 px-6 py-4">
              <button
                type="button"
                disabled={submitting || !canDecide}
                onClick={() => void commitDecision("reject")}
                className="rounded-xl border border-rose-500/35 bg-rose-950/30 px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-rose-200 transition hover:border-rose-400/70 hover:bg-rose-950/55 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submitting ? "Working…" : "Reject Plan"}
              </button>

              <HoldApproveButton
                label="Press & Hold to Approve"
                disabled={!canDecide}
                loading={submitting}
                onConfirm={() => commitDecision("approve")}
              />
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
