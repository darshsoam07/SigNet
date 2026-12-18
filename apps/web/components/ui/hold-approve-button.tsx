"use client";

import * as React from "react";
import { motion, useSpring } from "motion/react";

export interface HoldApproveButtonProps {
  label?: string;
  holdingLabel?: string;
  completedLabel?: string;
  holdDurationMs?: number;
  disabled?: boolean;
  loading?: boolean;
  onConfirm: () => Promise<void> | void;
  className?: string;
}

export function HoldApproveButton({
  label = "Press & Hold to Approve",
  holdingLabel = "Authorizing gate…",
  completedLabel = "Approved",
  holdDurationMs = 900,
  disabled = false,
  loading = false,
  onConfirm,
  className = "",
}: HoldApproveButtonProps) {
  const [holding, setHolding] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);
  const [progress, setProgress] = React.useState(0);

  const rafRef = React.useRef<number | null>(null);
  const startRef = React.useRef<number>(0);
  const triggeredRef = React.useRef<boolean>(false);

  const scaleSpring = useSpring(1, { stiffness: 450, damping: 24 });

  const cancelHold = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    scaleSpring.set(1);
    if (!triggeredRef.current) {
      setProgress(0);
    }
  }, [scaleSpring]);

  const startHold = React.useCallback(() => {
    if (disabled || loading || confirmed) return;
    triggeredRef.current = false;
    setHolding(true);
    scaleSpring.set(0.975);
    startRef.current = performance.now();

    const step = (now: number) => {
      const ratio = Math.min((now - startRef.current) / holdDurationMs, 1);
      setProgress(ratio);

      if (ratio >= 1 && !triggeredRef.current) {
        triggeredRef.current = true;
        setHolding(false);
        setConfirmed(true);
        scaleSpring.set(1.02);
        window.setTimeout(() => scaleSpring.set(1), 160);
        Promise.resolve(onConfirm()).catch(() => {
          triggeredRef.current = false;
          setConfirmed(false);
          setProgress(0);
        });
        return;
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [confirmed, disabled, holdDurationMs, loading, onConfirm, scaleSpring]);

  React.useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const isEmeraldPhase = confirmed || progress > 0.65;

  return (
    <motion.button
      type="button"
      disabled={disabled || loading}
      style={{ scale: scaleSpring }}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          cancelHold();
        }
      }}
      aria-busy={loading}
      aria-label={label}
      className={[
        "relative select-none overflow-hidden rounded-xl border px-5 py-2.5 text-xs font-semibold uppercase tracking-wider transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 disabled:cursor-not-allowed disabled:opacity-45",
        isEmeraldPhase
          ? "border-emerald-400/60 bg-emerald-950/50 text-emerald-100 shadow-[0_0_30px_-6px_rgba(16,185,129,0.65)]"
          : "border-amber-400/55 bg-amber-950/35 text-amber-100 shadow-[0_0_24px_-8px_rgba(245,158,11,0.55)] hover:border-amber-300/80",
        className,
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "pointer-events-none absolute inset-y-0 left-0 transition-colors duration-300",
          isEmeraldPhase
            ? "bg-gradient-to-r from-emerald-500/45 via-emerald-400/55 to-cyan-400/45"
            : "bg-gradient-to-r from-amber-500/35 via-amber-400/50 to-emerald-400/40",
        ].join(" ")}
        style={{ width: `${Math.round((confirmed ? 1 : progress) * 100)}%` }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
      />
      <span className="relative z-10 flex items-center justify-center gap-2">
        <span
          className={[
            "inline-block h-2 w-2 rounded-full",
            isEmeraldPhase
              ? "bg-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.95)]"
              : "bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.95)]",
          ].join(" ")}
        />
        <span>
          {loading
            ? "Committing approval…"
            : confirmed
              ? completedLabel
              : holding
                ? `${holdingLabel} ${Math.round(progress * 100)}%`
                : label}
        </span>
      </span>
    </motion.button>
  );
}
