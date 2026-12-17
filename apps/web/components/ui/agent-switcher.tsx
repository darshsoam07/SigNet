"use client";

import { AGENT_DOMAINS, type AgentDomain } from "@signet/contracts";
import { useRef, type KeyboardEvent } from "react";

import { DOMAIN_META } from "@/lib/domains";
import { cn } from "@/lib/utils";

interface AgentSwitcherProps {
  value: AgentDomain;
  onChange: (domain: AgentDomain) => void;
  className?: string;
}

/**
 * Watermelon UI-style "Select AI Agent" switcher.
 * WAI-ARIA listbox pattern: roving tabindex, Arrow keys move and select,
 * Home/End jump, type-ahead by first letter.
 */
export function AgentSwitcher({ value, onChange, className }: AgentSwitcherProps) {
  const optionsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const focusAndSelect = (index: number) => {
    const domain = AGENT_DOMAINS[index];
    if (!domain) return;
    onChange(domain);
    optionsRef.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = AGENT_DOMAINS.length - 1;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        event.preventDefault();
        focusAndSelect(index === last ? 0 : index + 1);
        break;
      case "ArrowUp":
      case "ArrowLeft":
        event.preventDefault();
        focusAndSelect(index === 0 ? last : index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusAndSelect(0);
        break;
      case "End":
        event.preventDefault();
        focusAndSelect(last);
        break;
      default: {
        if (event.key.length === 1) {
          const match = AGENT_DOMAINS.findIndex((domain) =>
            DOMAIN_META[domain].label
              .toLowerCase()
              .startsWith(event.key.toLowerCase()),
          );
          if (match >= 0) focusAndSelect(match);
        }
      }
    }
  };

  return (
    <div
      role="listbox"
      aria-label="Select AI agent"
      aria-orientation="vertical"
      className={cn("grid gap-1.5", className)}
    >
      {AGENT_DOMAINS.map((domain, index) => {
        const meta = DOMAIN_META[domain];
        const Icon = meta.icon;
        const selected = domain === value;
        return (
          <button
            key={domain}
            ref={(node) => {
              optionsRef.current[index] = node;
            }}
            type="button"
            role="option"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(domain)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "group flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all duration-300",
              selected
                ? "border-primary/60 bg-primary/10 shadow-[0_0_28px_rgba(34,211,238,0.22)]"
                : "border-transparent hover:border-border hover:bg-secondary/60",
            )}
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-transform duration-300 group-hover:scale-110"
              style={{
                color: meta.accent,
                borderColor: `${meta.accent}55`,
                backgroundColor: `${meta.accent}14`,
              }}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-foreground">
                {meta.role}
              </span>
              <span className="block truncate font-mono text-[11px] text-muted-foreground">
                {domain}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "ml-auto h-2 w-2 shrink-0 rounded-full transition-all duration-300",
                selected
                  ? "bg-primary shadow-[0_0_10px_rgba(34,211,238,0.9)]"
                  : "bg-muted-foreground/30",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
