"use client";

import * as React from "react";
import { motion, useMotionValue, useSpring } from "motion/react";

import { useReadyz, type ReadyzState } from "@/lib/use-readyz";

export interface HealthIndicatorProps {
  /** Optional override for tests or parent-managed polling. */
  state?: ReadyzState;
  className?: string;
}

export function HealthIndicator({
  state: providedState,
  className = "",
}: HealthIndicatorProps) {
  const polledState = useReadyz();
  const state = providedState ?? polledState;

  const pillRef = React.useRef<HTMLDivElement | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 260, damping: 18, mass: 0.5 });
  const y = useSpring(rawY, { stiffness: 260, damping: 18, mass: 0.5 });

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = pillRef.current?.getBoundingClientRect();
    if (!rect) return;
    rawX.set((event.clientX - (rect.left + rect.width / 2)) * 0.22);
    rawY.set((event.clientY - (rect.top + rect.height / 2)) * 0.26);
  };

  const handleMouseLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const view = React.useMemo(() => {
    switch (state.kind) {
      case "ready":
        return {
          label: "Orchestrator ready",
          sub: `mongo:${state.data.checks.mongodb} · redis:${state.data.checks.redis}`,
          dot: "bg-emerald-400",
          ring: "bg-emerald-400/50",
          border: "border-emerald-400/35 hover:border-emerald-400/65",
          glow: "shadow-[0_0_24px_-6px_rgba(16,185,129,0.55)]",
          text: "text-emerald-300",
        };
      case "not_ready":
        return {
          label: "Orchestrator degraded",
          sub: `mongo:${state.data.checks.mongodb} · redis:${state.data.checks.redis}`,
          dot: "bg-amber-400",
          ring: "bg-amber-400/50",
          border: "border-amber-400/40 hover:border-amber-400/70",
          glow: "shadow-[0_0_24px_-6px_rgba(245,158,11,0.55)]",
          text: "text-amber-300",
        };
      case "unreachable":
        return {
          label: "Orchestrator offline",
          sub: "/readyz unreachable",
          dot: "bg-rose-500",
          ring: "bg-rose-500/50",
          border: "border-rose-500/40 hover:border-rose-400/70",
          glow: "shadow-[0_0_24px_-6px_rgba(244,63,94,0.55)]",
          text: "text-rose-300",
        };
      default:
        return {
          label: "Checking orchestrator",
          sub: "probing /readyz",
          dot: "bg-cyan-400",
          ring: "bg-cyan-400/50",
          border: "border-cyan-400/30 hover:border-cyan-400/60",
          glow: "shadow-[0_0_20px_-6px_rgba(34,211,238,0.45)]",
          text: "text-cyan-300",
        };
    }
  }, [state]);

  return (
    <motion.div
      ref={pillRef}
      role="status"
      aria-live="polite"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ x, y }}
      title={view.sub}
      className={[
        "obsidian-glass inline-flex cursor-default items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
        view.border,
        view.glow,
        className,
      ].join(" ")}
    >
      <span className="relative flex h-2.5 w-2.5 items-center justify-center">
        <span
          className={[
            "heartbeat-ring absolute inline-flex h-full w-full rounded-full",
            view.ring,
          ].join(" ")}
        />
        <span
          className={["relative inline-flex h-2 w-2 rounded-full", view.dot].join(" ")}
        />
      </span>
      <span className={["tracking-tight", view.text].join(" ")}>{view.label}</span>
      <span className="hidden border-l border-slate-700/80 pl-2 font-mono text-[10px] text-slate-400 sm:inline">
        {view.sub}
      </span>
    </motion.div>
  );
}
