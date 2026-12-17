"use client";

import { useReadyz } from "@/lib/use-readyz";
import { cn } from "@/lib/utils";

/** Top health indicator reading GET /readyz (MongoDB + Redis ping). */
export function HealthIndicator({ className }: { className?: string }) {
  const state = useReadyz();

  const view =
    state.kind === "ready"
      ? { dot: "bg-status-done shadow-[0_0_10px_rgba(52,211,153,0.9)]", label: "Orchestrator ready", detail: "mongodb ok · redis ok" }
      : state.kind === "not_ready"
        ? {
            dot: "bg-status-awaiting-approval shadow-[0_0_10px_rgba(245,158,11,0.9)]",
            label: "Degraded",
            detail: `mongodb ${state.data.checks.mongodb} · redis ${state.data.checks.redis}`,
          }
        : state.kind === "unreachable"
          ? { dot: "bg-status-failed shadow-[0_0_10px_rgba(251,113,133,0.9)]", label: "Orchestrator offline", detail: "start FastAPI on :8000" }
          : { dot: "bg-status-queued animate-pulse", label: "Checking…", detail: "GET /readyz" };

  return (
    <div
      role="status"
      aria-label={`${view.label}. ${view.detail}`}
      className={cn(
        "glass-soft inline-flex items-center gap-2.5 rounded-full py-1.5 pl-3 pr-4",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", view.dot)} />
      <span className="text-xs font-medium text-foreground">{view.label}</span>
      <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
        {view.detail}
      </span>
    </div>
  );
}
