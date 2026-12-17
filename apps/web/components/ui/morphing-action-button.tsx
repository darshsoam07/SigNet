"use client";

import { Check, Loader2, Lock, Play, X } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type MorphState = "idle" | "running" | "awaiting" | "done" | "failed";

interface MorphingActionButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  state: MorphState;
  idleLabel: string;
}

const STATE_STYLE: Record<
  MorphState,
  { label: string; className: string; icon: typeof Play }
> = {
  idle: {
    label: "",
    className:
      "bg-primary text-primary-foreground shadow-[0_0_28px_rgba(34,211,238,0.4)] hover:bg-primary/90",
    icon: Play,
  },
  running: {
    label: "Agent running",
    className:
      "bg-accent text-accent-foreground shadow-[0_0_28px_rgba(99,102,241,0.5)]",
    icon: Loader2,
  },
  awaiting: {
    label: "Awaiting approval",
    className:
      "bg-status-awaiting-approval text-obsidian-950 shadow-[0_0_28px_rgba(245,158,11,0.45)]",
    icon: Lock,
  },
  done: {
    label: "Run complete",
    className:
      "bg-status-done text-obsidian-950 shadow-[0_0_28px_rgba(52,211,153,0.4)]",
    icon: Check,
  },
  failed: {
    label: "Run failed — retry",
    className:
      "bg-status-failed text-obsidian-950 shadow-[0_0_28px_rgba(251,113,133,0.45)]",
    icon: X,
  },
};

/**
 * Morphing action button: label, icon, colour and width transition
 * between run states instead of swapping abruptly. State changes are
 * announced via aria-live for screen readers.
 */
export function MorphingActionButton({
  state,
  idleLabel,
  className,
  disabled,
  ...props
}: MorphingActionButtonProps) {
  const style = STATE_STYLE[state];
  const Icon = style.icon;
  const label = state === "idle" ? idleLabel : style.label;
  return (
    <button
      type="button"
      disabled={disabled || state === "running"}
      aria-live="polite"
      data-state={state}
      className={cn(
        "inline-flex h-11 min-w-44 items-center justify-center gap-2 rounded-lg px-6 text-sm font-semibold transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-80",
        style.className,
        className,
      )}
      {...props}
    >
      <Icon
        className={cn("h-4 w-4 shrink-0", state === "running" && "animate-spin")}
        aria-hidden="true"
      />
      <span key={label} className="transition-opacity duration-300">
        {label}
      </span>
    </button>
  );
}
