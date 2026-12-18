"use client";

import * as React from "react";
import type { AgentDomain, RunStatus } from "@signet/contracts";

import {
  approveRun,
  getRun,
  listRuns,
  mintDevToken,
  rejectRun,
  startRun,
  type RunRecord,
} from "@/lib/api";
import { DOMAIN_META, type SceneStatus } from "@/lib/domains";
import { useRunStream } from "@/lib/use-run-stream";
import { AgentDepthCanvas } from "@/components/scene/AgentDepthCanvas";
import { KineticHeadline } from "@/components/ui/kinetic-headline";
import { HealthIndicator } from "@/components/health/HealthIndicator";
import { AgentSwitcher } from "@/components/ui/agent-switcher";
import { AgentTopology } from "@/components/topology/AgentTopology";
import {
  RunConsole,
  type RunMetricsCounts,
} from "@/components/console/RunConsole";
import { DataTable } from "@/components/ui/data-table";
import { ApprovalDrawer } from "@/components/approval/ApprovalDrawer";
import {
  MorphingActionButton,
  type MorphingButtonState,
} from "@/components/ui/morphing-action-button";

export interface HomeExperienceProps {
  initialDomain: AgentDomain;
}

export function HomeExperience({ initialDomain }: HomeExperienceProps) {
  const [domain, setDomain] = React.useState<AgentDomain>(initialDomain);
  const [prompt, setPrompt] = React.useState<string>(
    DOMAIN_META[initialDomain].samplePrompt,
  );
  const [runs, setRuns] = React.useState<RunRecord[]>([]);
  const [activeRunId, setActiveRunId] = React.useState<string | null>(null);
  const [inspectedRunId, setInspectedRunId] = React.useState<string | null>(
    null,
  );
  const [statusFilter, setStatusFilter] = React.useState<RunStatus | "all">(
    "all",
  );
  const [dispatching, setDispatching] = React.useState(false);
  const [consoleError, setConsoleError] = React.useState<string | null>(null);

  const stream = useRunStream(activeRunId);

  const refreshRuns = React.useCallback(async () => {
    try {
      const latest = await listRuns({ limit: 50 });
      setRuns(latest);
    } catch {
      // HealthIndicator already surfaces orchestrator connectivity state.
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void listRuns({ limit: 50 })
      .then((latest) => {
        if (!cancelled) setRuns(latest);
      })
      .catch(() => {
        // HealthIndicator already surfaces orchestrator connectivity state.
      });
    return () => {
      cancelled = true;
    };
  }, [stream.status]);

  const handleDomainChange = React.useCallback((next: AgentDomain) => {
    setDomain(next);
    setPrompt(DOMAIN_META[next].samplePrompt);
  }, []);

  const handleDispatch = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!prompt.trim() || dispatching) return;
    setDispatching(true);
    setConsoleError(null);
    try {
      const started = await startRun({
        prompt: prompt.trim(),
        domain,
        requestedBy: "web-operator",
        wait: false,
      });
      setActiveRunId(started.runId);
      await refreshRuns();
    } catch (err: unknown) {
      setConsoleError(
        err instanceof Error ? err.message : "Failed to dispatch specialist run",
      );
    } finally {
      setDispatching(false);
    }
  };

  const quickDecide = React.useCallback(
    async (runId: string, decision: "approve" | "reject") => {
      setConsoleError(null);
      try {
        const latest = await getRun(runId);
        const token = await mintDevToken("web-operator", "operator");
        if (decision === "approve") {
          await approveRun(
            runId,
            token,
            "Authorized via mission-control hold gate",
            latest.dryRun?.digest,
          );
        } else {
          await rejectRun(
            runId,
            token,
            "Rejected via mission-control console",
            latest.dryRun?.digest,
          );
        }
        await refreshRuns();
      } catch (err: unknown) {
        setConsoleError(
          err instanceof Error ? err.message : `Failed to ${decision} run`,
        );
        throw err;
      }
    },
    [refreshRuns],
  );

  const metrics: RunMetricsCounts = React.useMemo(() => {
    return runs.reduce<RunMetricsCounts>(
      (acc, run) => {
        if (run.status === "queued") acc.queued += 1;
        else if (run.status === "running") acc.running += 1;
        else if (run.status === "awaiting_approval") acc.awaiting_approval += 1;
        else if (run.status === "done") acc.done += 1;
        return acc;
      },
      { queued: 0, running: 0, awaiting_approval: 0, done: 0 },
    );
  }, [runs]);

  const activeRunRecord = React.useMemo(
    () => runs.find((r) => r.runId === activeRunId) ?? null,
    [runs, activeRunId],
  );

  const effectiveStatus: RunStatus | null =
    stream.status ?? activeRunRecord?.status ?? null;
  const sceneStatus: SceneStatus = effectiveStatus ?? "idle";

  const buttonState: MorphingButtonState = dispatching
    ? "running"
    : effectiveStatus === "queued" || effectiveStatus === "running"
      ? "running"
      : effectiveStatus === "awaiting_approval"
        ? "awaiting"
        : effectiveStatus === "done"
          ? "done"
          : effectiveStatus === "failed"
            ? "failed"
            : "idle";

  const inspectedRun = React.useMemo(
    () => runs.find((r) => r.runId === inspectedRunId) ?? null,
    [runs, inspectedRunId],
  );

  return (
    <main className="relative mx-auto flex min-h-screen w-full max-w-[1440px] flex-col gap-10 px-4 pb-24 pt-6 sm:px-6 lg:px-10">
      {/* Top Mission Control Deck Bar */}
      <header className="relative z-20 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-500/10 font-mono text-sm font-bold text-cyan-300 shadow-[0_0_24px_-6px_rgba(34,211,238,0.65)]">
            SN
          </div>
          <div>
            <span className="font-mono text-sm font-semibold tracking-[0.18em] text-slate-100">
              SIGNET
            </span>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
              AI DevOps Control Plane
            </p>
          </div>
        </div>

        <HealthIndicator />
      </header>

      {/* 1. Spatial Command Stage & 3D Orbital Core */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800/80 bg-[#030816]/80 px-5 py-8 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] sm:px-8 sm:py-10">
        <AgentDepthCanvas domain={domain} status={sceneStatus} />

        <div className="relative z-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-[1.06fr_1fr]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-300">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
              Policy-Gated Multi-Agent Orchestrator
            </div>

            <KineticHeadline
              text="Eight DevOps specialists. One supervisor. Zero unapproved changes."
              className="max-w-xl text-3xl font-semibold leading-[1.1] tracking-tight text-slate-50 sm:text-5xl"
            />

            <p className="max-w-lg text-sm leading-relaxed text-slate-300/90 sm:text-base">
              Dispatch domain specialists across CI/CD, Kubernetes, cloud infrastructure,
              and security—every mutating plan pauses at a cryptographically signed approval gate.
            </p>

            <form
              onSubmit={handleDispatch}
              className="obsidian-glass rounded-2xl p-3.5"
            >
              <label
                htmlFor="signet-command-input"
                className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
              >
                <span>Target: {DOMAIN_META[domain].role}</span>
                <span className="text-cyan-400">Signed dry-run first</span>
              </label>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="signet-command-input"
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe an incident, rollout failure, or cost drift…"
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-950/85 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
                />
                <MorphingActionButton
                  type="submit"
                  state={buttonState}
                  idleLabel="Run agent"
                  disabled={!prompt.trim()}
                />
              </div>
            </form>
          </div>

          <AgentSwitcher value={domain} onChange={handleDomainChange} />
        </div>
      </section>

      {/* 2. Interactive 2.5D Neural Topology */}
      <AgentTopology
        activeDomain={domain}
        onSelectDomain={handleDomainChange}
      />

      {/* 3. Live Execution Console & Odometer Counters */}
      <RunConsole
        domain={domain}
        runId={activeRunId}
        status={effectiveStatus}
        connection={stream.connection}
        events={
          stream.events.length > 0
            ? stream.events
            : (activeRunRecord?.events ?? [])
        }
        metrics={metrics}
        errorMessage={consoleError}
        onQuickApprove={(id) => quickDecide(id, "approve")}
        onQuickReject={(id) => quickDecide(id, "reject")}
        onInspectRun={(id) => setInspectedRunId(id)}
      />

      {/* 4. Living MongoDB Telemetry Ledger */}
      <DataTable
        runs={runs}
        selectedRunId={inspectedRunId}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onSelectRun={(run) => {
          setActiveRunId(run.runId);
          setDomain(run.domain);
          setInspectedRunId(run.runId);
        }}
      />

      {/* Spring-Animated Slide-Over Inspector */}
      <ApprovalDrawer
        run={inspectedRun}
        open={inspectedRun !== null}
        onClose={() => setInspectedRunId(null)}
        onDecisionCommitted={async () => {
          await refreshRuns();
        }}
      />
    </main>
  );
}
