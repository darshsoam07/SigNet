"use client";

import { RUN_STATUSES, type RunStatus } from "@signet/contracts";
import { useRef, type KeyboardEvent } from "react";

import { STATUS_ACCENT, STATUS_LABEL } from "@/lib/domains";
import { cn } from "@/lib/utils";

export type StatusFilter = RunStatus | "all";

interface StatusPickerProps {
  value: StatusFilter;
  onChange: (status: StatusFilter) => void;
  className?: string;
}

const OPTIONS: StatusFilter[] = ["all", ...RUN_STATUSES];

/**
 * Watermelon UI-style status picker (run-history filter).
 * WAI-ARIA radiogroup pattern with roving tabindex and arrow keys.
 */
export function StatusPicker({ value, onChange, className }: StatusPickerProps) {
  const optionsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const focusAndSelect = (index: number) => {
    const option = OPTIONS[index];
    if (!option) return;
    onChange(option);
    optionsRef.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = OPTIONS.length - 1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusAndSelect(index === last ? 0 : index + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusAndSelect(index === 0 ? last : index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAndSelect(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAndSelect(last);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="Filter runs by status"
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {OPTIONS.map((option, index) => {
        const selected = option === value;
        const accent = option === "all" ? "#22d3ee" : STATUS_ACCENT[option];
        return (
          <button
            key={option}
            ref={(node) => {
              optionsRef.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-300",
              selected
                ? "text-foreground"
                : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
            style={
              selected
                ? {
                    borderColor: `${accent}88`,
                    backgroundColor: `${accent}1f`,
                    boxShadow: `0 0 18px ${accent}33`,
                  }
                : undefined
            }
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: accent }}
            />
            {option === "all" ? "All runs" : STATUS_LABEL[option]}
          </button>
        );
      })}
    </div>
  );
}
