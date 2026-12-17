"use client";

import { AGENT_DOMAINS, type AgentDomain } from "@signet/contracts";
import Link from "next/link";

import { DOMAIN_META, STATUS_ACCENT, type SceneStatus } from "@/lib/domains";
import { cn, hexDigest } from "@/lib/utils";

interface AgentTopologyProps {
  activeDomain: AgentDomain;
  status: SceneStatus;
  onSelect: (domain: AgentDomain) => void;
  className?: string;
}

/**
 * Web3-style node topology: supervisor router at the core, connector
 * lines out to the 8 specialist nodes. Active node glows with its
 * accent; the live connector animates while a run is in flight.
 */
export function AgentTopology({
  activeDomain,
  status,
  onSelect,
  className,
}: AgentTopologyProps) {
  const center = { x: 400, y: 190 };
  const radiusX = 330;
  const radiusY = 148;

  return (
    <div className={cn("glass relative overflow-hidden rounded-xl", className)}>
      <div className="telemetry-grid pointer-events-none absolute inset-0" />
      <svg
        viewBox="0 0 800 380"
        role="img"
        aria-label={`Supervisor router connected to 8 specialist agents. Active: ${DOMAIN_META[activeDomain].role}.`}
        className="relative block w-full"
      >
        {AGENT_DOMAINS.map((domain, index) => {
          const angle = (index / AGENT_DOMAINS.length) * Math.PI * 2 - Math.PI / 2;
          const x = center.x + Math.cos(angle) * radiusX;
          const y = center.y + Math.sin(angle) * radiusY;
          const active = domain === activeDomain;
          return (
            <line
              key={`line-${domain}`}
              x1={center.x}
              y1={center.y}
              x2={x}
              y2={y}
              stroke={active ? STATUS_ACCENT[status] : "rgba(148,184,255,0.28)"}
              strokeWidth={active ? 1.8 : 1}
              className={active && status === "running" ? "connector-flow" : undefined}
            />
          );
        })}

        <g>
          <circle
            cx={center.x}
            cy={center.y}
            r="34"
            fill="rgba(13,19,34,0.92)"
            stroke={STATUS_ACCENT[status]}
            strokeWidth="1.6"
          />
          <circle
            cx={center.x}
            cy={center.y}
            r="44"
            fill="none"
            stroke={`${STATUS_ACCENT[status]}44`}
            strokeWidth="1"
            className={status === "running" ? "animate-ring-pulse" : undefined}
            style={{ transformOrigin: `${center.x}px ${center.y}px` }}
          />
          <text
            x={center.x}
            y={center.y - 2}
            textAnchor="middle"
            fill="#e6edf7"
            fontSize="11"
            fontFamily="ui-monospace, monospace"
            fontWeight="600"
          >
            SUPERVISOR
          </text>
          <text
            x={center.x}
            y={center.y + 13}
            textAnchor="middle"
            fill="#8b98b4"
            fontSize="9"
            fontFamily="ui-monospace, monospace"
          >
            {hexDigest("supervisor-router").slice(0, 12)}
          </text>
        </g>

        {AGENT_DOMAINS.map((domain, index) => {
          const meta = DOMAIN_META[domain];
          const angle = (index / AGENT_DOMAINS.length) * Math.PI * 2 - Math.PI / 2;
          const x = center.x + Math.cos(angle) * radiusX;
          const y = center.y + Math.sin(angle) * radiusY;
          const active = domain === activeDomain;
          return (
            <g key={domain}>
              <circle
                cx={x}
                cy={y}
                r={active ? 13 : 9}
                fill="rgba(9,13,24,0.95)"
                stroke={meta.accent}
                strokeWidth={active ? 2.2 : 1.2}
                style={{
                  filter: active ? `drop-shadow(0 0 10px ${meta.accent})` : undefined,
                  transition: "all 400ms ease",
                }}
              />
              <circle cx={x} cy={y} r="3" fill={meta.accent} />
              <text
                x={x}
                y={y + (y < center.y ? -20 : 28)}
                textAnchor="middle"
                fill={active ? "#e6edf7" : "#8b98b4"}
                fontSize="11"
                fontWeight={active ? "600" : "400"}
              >
                {meta.label}
              </text>
              <text
                x={x}
                y={y + (y < center.y ? -8 : 40)}
                textAnchor="middle"
                fill="#5b6b8c"
                fontSize="8.5"
                fontFamily="ui-monospace, monospace"
              >
                {domain}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="relative flex flex-wrap gap-1.5 border-t border-border px-4 py-3">
        {AGENT_DOMAINS.map((domain) => (
          <Link
            key={domain}
            href={`/agents/${domain}`}
            onClick={() => onSelect(domain)}
            aria-current={domain === activeDomain ? "page" : undefined}
            className={cn(
              "rounded-full border px-2.5 py-1 font-mono text-[11px] transition-all duration-300",
              domain === activeDomain
                ? "border-primary/60 bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            {domain}
          </Link>
        ))}
      </div>
    </div>
  );
}
