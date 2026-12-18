"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";

export interface OdometerCounterProps {
  value: number;
  label: string;
  tone?: "slate" | "cyan" | "amber" | "emerald";
}

const TONE_STYLES = {
  slate: "text-slate-200 border-slate-800/80 bg-slate-950/65",
  cyan: "text-cyan-300 border-cyan-500/25 bg-cyan-950/20",
  amber: "text-amber-300 border-amber-500/30 bg-amber-950/20",
  emerald: "text-emerald-300 border-emerald-500/25 bg-emerald-950/20",
} as const;

export function OdometerCounter({
  value,
  label,
  tone = "slate",
}: OdometerCounterProps) {
  const digits = String(Math.max(0, Math.floor(value))).split("");

  return (
    <div
      className={[
        "flex flex-col justify-between rounded-xl border px-3.5 py-2.5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]",
        TONE_STYLES[tone],
      ].join(" ")}
    >
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
        {label}
      </span>

      <div
        className="mt-1 flex h-7 items-center overflow-hidden font-mono text-xl font-semibold tabular-nums"
        aria-label={`${label}: ${value}`}
      >
        {digits.map((digit, index) => (
          <div
            key={`place-${digits.length - index}`}
            className="relative h-7 w-[0.68em] overflow-hidden"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${index}-${digit}`}
                initial={{ y: "100%", opacity: 0 }}
                animate={{ y: "0%", opacity: 1 }}
                exit={{ y: "-100%", opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="absolute inset-0 flex items-center justify-center"
              >
                {digit}
              </motion.span>
            </AnimatePresence>
          </div>
        ))}
      </div>
    </div>
  );
}
