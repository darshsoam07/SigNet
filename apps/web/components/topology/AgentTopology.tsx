"use client";

import * as React from "react";
import type { AgentDomain } from "@signet/contracts";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import { DOMAIN_META } from "@/lib/domains";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
}

export interface AgentTopologyProps {
  activeDomain: AgentDomain;
  onSelectDomain: (domain: AgentDomain) => void;
}

const ALL_DOMAINS = Object.values(DOMAIN_META);
const CENTER = 240;
const RADIUS = 162;

const SHORT_CODES: Record<AgentDomain, string> = {
  ci_cd: "CI/CD",
  cloud_infra: "CLOUD",
  code_analysis: "CODE",
  security_scanning: "SEC",
  container_orchestration: "K8S",
  performance_monitoring: "PERF",
  load_testing: "LOAD",
  incident_response: "INC",
};

export function AgentTopology({
  activeDomain,
  onSelectDomain,
}: AgentTopologyProps) {
  const sectionRef = React.useRef<HTMLElement | null>(null);
  const wheelRef = React.useRef<SVGGElement | null>(null);
  const onSelectRef = React.useRef(onSelectDomain);

  React.useEffect(() => {
    onSelectRef.current = onSelectDomain;
  }, [onSelectDomain]);

  const activeIndex = Math.max(
    0,
    ALL_DOMAINS.findIndex((m) => m.domain === activeDomain),
  );
  const stepDeg = 360 / ALL_DOMAINS.length;
  const targetRotation = 90 - activeIndex * stepDeg;

  useGSAP(
    () => {
      if (!wheelRef.current) return;
      gsap.to(wheelRef.current, {
        rotation: targetRotation,
        transformOrigin: `${CENTER}px ${CENTER}px`,
        duration: 0.85,
        ease: "power3.out",
        overwrite: "auto",
      });
    },
    { scope: sectionRef, dependencies: [targetRotation] },
  );

  useGSAP(
    () => {
      if (
        typeof window === "undefined" ||
        typeof window.matchMedia !== "function" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        !sectionRef.current
      ) {
        return;
      }

      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px)", () => {
        let lastIdx = -1;
        ScrollTrigger.create({
          trigger: sectionRef.current,
          start: "top 12%",
          end: "+=560",
          pin: true,
          scrub: 0.4,
          onUpdate: (self) => {
            const idx = Math.min(
              ALL_DOMAINS.length - 1,
              Math.floor(self.progress * ALL_DOMAINS.length),
            );
            const target = ALL_DOMAINS[idx];
            if (target && idx !== lastIdx) {
              lastIdx = idx;
              onSelectRef.current(target.domain);
            }
          },
        });
      });

      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  const activeMeta = DOMAIN_META[activeDomain];

  return (
    <section
      ref={sectionRef}
      aria-label="Interactive 2.5D Neural Topology"
      className="obsidian-glass rounded-2xl p-6 sm:p-8"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-400">
            Neural Routing Topology
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-100">
            Supervisor Orchestration Plane
          </h2>
        </div>

        <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/25 px-3.5 py-2 font-mono text-xs text-cyan-200">
          Active route: <span className="text-slate-400">SUPERVISOR →</span>{" "}
          <span style={{ color: activeMeta.accent }} className="font-semibold">
            {activeMeta.label}
          </span>
        </div>
      </div>

      {/* 2.5D Holographic Radar Plane */}
      <div className="radar-stage mx-auto my-6 flex max-w-[520px] items-center justify-center">
        <div className="radar-plane relative w-full">
          <svg
            viewBox="0 0 480 480"
            className="h-auto w-full drop-shadow-[0_28px_48px_rgba(34,211,238,0.14)]"
            role="img"
            aria-label="Supervisor routing diagram"
          >
            <defs>
              <radialGradient id="radar-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="rgba(34,211,238,0.28)" />
                <stop offset="65%" stopColor="rgba(15,23,42,0.12)" />
                <stop offset="100%" stopColor="rgba(2,6,23,0)" />
              </radialGradient>
              <filter id="cyan-bloom" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <circle cx={CENTER} cy={CENTER} r={220} fill="url(#radar-glow)" />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke="rgba(148,163,184,0.18)"
              strokeDasharray="4 6"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={104}
              fill="none"
              stroke="rgba(34,211,238,0.16)"
            />

            <g ref={wheelRef}>
              {ALL_DOMAINS.map((meta, index) => {
                const angleRad = ((index * stepDeg) * Math.PI) / 180;
                const x = CENTER + Math.cos(angleRad) * RADIUS;
                const y = CENTER + Math.sin(angleRad) * RADIUS;
                const isActive = meta.domain === activeDomain;
                const routePath = `M ${CENTER} ${CENTER} L ${x.toFixed(1)} ${y.toFixed(1)}`;

                return (
                  <g key={meta.domain}>
                    <path
                      d={routePath}
                      stroke={
                        isActive ? `${meta.accent}88` : "rgba(100,116,139,0.22)"
                      }
                      strokeWidth={isActive ? 2 : 1}
                    />

                    {isActive && (
                      <>
                        <path
                          d={routePath}
                          stroke={meta.accent}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                          filter="url(#cyan-bloom)"
                          className="animate-beam-dash"
                        />
                        <circle r={4} fill="#67e8f9" filter="url(#cyan-bloom)">
                          <animateMotion
                            dur="1.35s"
                            repeatCount="indefinite"
                            path={routePath}
                          />
                        </circle>
                        <circle r={2.5} fill={meta.accent} opacity={0.9}>
                          <animateMotion
                            dur="1.35s"
                            begin="0.65s"
                            repeatCount="indefinite"
                            path={routePath}
                          />
                        </circle>
                      </>
                    )}

                    <g
                      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${-targetRotation})`}
                      onClick={() => onSelectDomain(meta.domain)}
                      className="cursor-pointer"
                    >
                      <circle
                        r={isActive ? 27 : 20}
                        fill={
                          isActive ? "rgba(8,51,68,0.94)" : "rgba(15,23,42,0.92)"
                        }
                        stroke={isActive ? meta.accent : "rgba(148,163,184,0.32)"}
                        strokeWidth={isActive ? 2 : 1.2}
                        filter={isActive ? "url(#cyan-bloom)" : undefined}
                      />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        fill={isActive ? "#ecfeff" : "#94a3b8"}
                        fontSize={isActive ? "10" : "9"}
                        fontFamily="ui-monospace, SFMono-Regular, monospace"
                        fontWeight={isActive ? 700 : 500}
                      >
                        {SHORT_CODES[meta.domain]}
                      </text>
                    </g>
                  </g>
                );
              })}
            </g>

            {/* Upright Supervisor Core */}
            <g>
              <circle
                cx={CENTER}
                cy={CENTER}
                r={46}
                fill="rgba(4,12,24,0.96)"
                stroke="#22d3ee"
                strokeWidth={2}
                filter="url(#cyan-bloom)"
              />
              <circle
                cx={CENTER}
                cy={CENTER}
                r={38}
                fill="none"
                stroke="rgba(34,211,238,0.3)"
                strokeDasharray="3 4"
              />
              <text
                x={CENTER}
                y={CENTER - 3}
                textAnchor="middle"
                fill="#ecfeff"
                fontSize="10.5"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fontWeight={700}
                letterSpacing="0.14em"
              >
                SUPERVISOR
              </text>
              <text
                x={CENTER}
                y={CENTER + 12}
                textAnchor="middle"
                fill="#22d3ee"
                fontSize="8.5"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                POLICY GATE
              </text>
            </g>
          </svg>
        </div>
      </div>

      {/* Bottom Interactive Specialist Pills */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {ALL_DOMAINS.map((meta) => {
          const isActive = meta.domain === activeDomain;
          return (
            <button
              key={meta.domain}
              type="button"
              onClick={() => onSelectDomain(meta.domain)}
              style={
                isActive
                  ? {
                      borderColor: `${meta.accent}aa`,
                      boxShadow: `0 0 20px -6px ${meta.accent}`,
                    }
                  : undefined
              }
              className={[
                "rounded-full border px-3.5 py-1.5 font-mono text-xs transition-all",
                isActive
                  ? "bg-cyan-500/15 text-cyan-100"
                  : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-600 hover:text-slate-200",
              ].join(" ")}
            >
              {meta.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
