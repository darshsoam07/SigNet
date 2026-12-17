import type { RunStatus } from "@signet/contracts";
import { Check, Clock, Lock, X } from "lucide-react";

import { STATUS_LABEL, type SceneStatus } from "@/lib/domains";
import { cn } from "@/lib/utils";

const STEPS: RunStatus[] = ["queued", "running", "awaiting_approval", "done"];

interface StepIndicatorProps {
  status: SceneStatus;
  className?: string;
}

/**
 * Run lifecycle step indicator:
 * queued -> running -> awaiting_approval -> done, with failed as the
 * terminal branch. Exposed as an ordered list with aria-current="step".
 */
export function StepIndicator({ status, className }: StepIndicatorProps) {
  const failed = status === "failed";
  const activeIndex =
    status === "idle" ? -1 : failed ? 1 : STEPS.indexOf(status);

  return (
    <ol
      aria-label={`Run progress: ${status === "idle" ? "not started" : STATUS_LABEL[status]}`}
      className={cn("flex items-center gap-0", className)}
    >
      {STEPS.map((step, index) => {
        const complete = !failed && index < activeIndex;
        const current = index === activeIndex;
        const isLockStep = step === "awaiting_approval";
        return (
          <li key={step} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <span
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full border font-mono text-xs transition-all duration-500",
                  complete &&
                    "border-status-done/60 bg-status-done/15 text-status-done",
                  current &&
                    !failed &&
                    (isLockStep
                      ? "animate-ring-pulse border-status-awaiting-approval bg-status-awaiting-approval/15 text-status-awaiting-approval shadow-[0_0_22px_rgba(245,158,11,0.45)]"
                      : "animate-ring-pulse border-status-running bg-status-running/15 text-status-running shadow-[0_0_22px_rgba(129,140,248,0.45)]"),
                  current &&
                    failed &&
                    "animate-ring-pulse border-status-failed bg-status-failed/15 text-status-failed shadow-[0_0_22px_rgba(251,113,133,0.5)]",
                  !complete &&
                    !current &&
                    "border-border bg-obsidian-800/60 text-muted-foreground",
                )}
              >
                {complete ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : current && failed ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : isLockStep ? (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                ) : step === "queued" ? (
                  <Clock className="h-4 w-4" aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  "whitespace-nowrap text-[11px] font-medium",
                  current ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {failed && current ? STATUS_LABEL.failed : STATUS_LABEL[step]}
              </span>
            </div>
            {index < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "mx-2 mb-5 h-px w-8 transition-colors duration-500 sm:w-14",
                  index < activeIndex && !failed
                    ? "bg-status-done/70"
                    : "bg-border",
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
