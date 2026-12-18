"use client";

import * as React from "react";
import { motion } from "motion/react";

export type MorphingButtonState =
  | "idle"
  | "running"
  | "awaiting"
  | "done"
  | "failed";

export interface MorphingActionButtonProps {
  state: MorphingButtonState;
  idleLabel: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}

const STATE_CONFIG: Record<
  MorphingButtonState,
  { label: (idle: string) => string; classes: string; dot: string }
> = {
  idle: {
    label: (idle) => idle,
    classes:
      "border-cyan-400/50 bg-cyan-500/20 text-cyan-100 shadow-[0_0_24px_-6px_rgba(34,211,238,0.6)] hover:bg-cyan-400/30",
    dot: "bg-cyan-300",
  },
  running: {
    label: () => "Running specialist…",
    classes:
      "border-indigo-400/50 bg-indigo-500/20 text-indigo-100 shadow-[0_0_24px_-6px_rgba(129,140,248,0.6)]",
    dot: "bg-indigo-300 animate-pulse",
  },
  awaiting: {
    label: () => "Awaiting approval",
    classes:
      "badge-amber-shimmer text-amber-200 shadow-[0_0_24px_-6px_rgba(245,158,11,0.55)]",
    dot: "bg-amber-300 animate-pulse",
  },
  done: {
    label: (idle) => idle,
    classes:
      "border-emerald-400/50 bg-emerald-500/20 text-emerald-100 shadow-[0_0_24px_-6px_rgba(16,185,129,0.55)] hover:bg-emerald-400/25",
    dot: "bg-emerald-300",
  },
  failed: {
    label: (idle) => idle,
    classes:
      "border-rose-400/50 bg-rose-500/20 text-rose-100 shadow-[0_0_24px_-6px_rgba(251,113,133,0.55)] hover:bg-rose-400/25",
    dot: "bg-rose-300",
  },
};

export function MorphingActionButton({
  state,
  idleLabel,
  onClick,
  disabled = false,
  type = "button",
  className = "",
}: MorphingActionButtonProps) {
  const cfg = STATE_CONFIG[state];
  const isDisabled = disabled || state === "running";

  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={isDisabled}
      whileTap={isDisabled ? undefined : { scale: 0.97 }}
      aria-busy={state === "running"}
      className={[
        "relative inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 disabled:cursor-not-allowed disabled:opacity-60",
        cfg.classes,
        className,
      ].join(" ")}
    >
      <span className={["h-2 w-2 rounded-full", cfg.dot].join(" ")} />
      <span>{cfg.label(idleLabel)}</span>
    </motion.button>
  );
}
