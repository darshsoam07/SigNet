"use client";

import * as React from "react";
import type { AgentDomain } from "@signet/contracts";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";

import { DOMAIN_META, type DomainMeta } from "@/lib/domains";

export interface AgentSwitcherProps {
  value: AgentDomain;
  onChange: (domain: AgentDomain) => void;
  className?: string;
}

const ALL_DOMAINS = Object.values(DOMAIN_META);

function generateWaveformPath(seed: number, phase: number): string {
  const points: string[] = [];
  const width = 120;
  const mid = 14;
  for (let x = 0; x <= width; x += 6) {
    const t = (x / width) * Math.PI * 3.5 + seed * 1.3 + phase;
    const amp = 4.5 + Math.sin(seed + x * 0.08) * 3.5;
    const y = mid + Math.sin(t) * amp * Math.cos(t * 0.45);
    points.push(`${x === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return points.join(" ");
}

function MagneticAgentCard({
  meta,
  index,
  isSelected,
  onSelect,
}: {
  meta: DomainMeta;
  index: number;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const cardRef = React.useRef<HTMLButtonElement | null>(null);
  const [hovered, setHovered] = React.useState(false);

  const mouseX = useMotionValue(0.5);
  const mouseY = useMotionValue(0.5);

  const rotateX = useSpring(useTransform(mouseY, [0, 1], [9, -9]), {
    stiffness: 320,
    damping: 26,
  });
  const rotateY = useSpring(useTransform(mouseX, [0, 1], [-10, 10]), {
    stiffness: 320,
    damping: 26,
  });

  const handleMouseMove = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    mouseX.set(px);
    mouseY.set(py);
    cardRef.current?.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
    cardRef.current?.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    mouseX.set(0.5);
    mouseY.set(0.5);
  };

  const waveA = React.useMemo(() => generateWaveformPath(index + 1, 0), [index]);
  const waveB = React.useMemo(
    () => generateWaveformPath(index + 1, Math.PI * 0.85),
    [index],
  );
  const Icon = meta.icon;

  return (
    <div style={{ perspective: 900 }}>
      <motion.button
        ref={cardRef}
        type="button"
        onClick={onSelect}
        onMouseEnter={() => setHovered(true)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{
          rotateX,
          rotateY,
          transformStyle: "preserve-3d",
          borderColor: isSelected ? `${meta.accent}88` : undefined,
          boxShadow: isSelected
            ? `inset 0 1px 0 0 rgba(255,255,255,0.14), 0 0 28px -10px ${meta.accent}`
            : undefined,
        }}
        whileTap={{ scale: 0.98 }}
        aria-pressed={isSelected}
        className={[
          "spotlight-surface group relative flex h-full w-full flex-col justify-between rounded-xl border p-3.5 text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70",
          isSelected
            ? "bg-slate-900/92"
            : "border-slate-800/80 bg-slate-950/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)] hover:border-cyan-400/35 hover:bg-slate-900/80",
        ].join(" ")}
      >
        {isSelected && (
          <motion.span
            layoutId="active-agent-beacon"
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            style={{
              background: `linear-gradient(90deg, transparent, ${meta.accent}, transparent)`,
            }}
            className="pointer-events-none absolute inset-x-3 top-0 h-[2px] rounded-full"
          />
        )}

        <div
          className="flex items-start justify-between gap-2"
          style={{ transform: "translateZ(18px)" }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/90"
              style={{
                color: isSelected || hovered ? meta.accent : "#94a3b8",
                borderColor: isSelected ? `${meta.accent}55` : undefined,
              }}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold tracking-tight text-slate-100">
                {meta.label}
              </h3>
              <p className="truncate font-mono text-[10px] text-slate-400">
                {meta.readTools[0]}
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-md bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 ring-1 ring-slate-800">
            0{index + 1}
          </span>
        </div>

        <p
          className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-400"
          style={{ transform: "translateZ(12px)" }}
        >
          {meta.tagline}
        </p>

        <div
          className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2"
          style={{ transform: "translateZ(16px)" }}
        >
          <svg
            viewBox="0 0 120 28"
            className="h-5 w-full overflow-visible"
            aria-hidden="true"
          >
            <motion.path
              d={waveA}
              fill="none"
              stroke={isSelected || hovered ? meta.accent : "#334155"}
              strokeWidth={isSelected || hovered ? 1.65 : 1.1}
              strokeLinecap="round"
              animate={
                isSelected || hovered
                  ? { d: [waveA, waveB, waveA], opacity: [0.65, 1, 0.65] }
                  : { d: waveA, opacity: 0.45 }
              }
              transition={{
                duration: 2.2,
                repeat: isSelected || hovered ? Infinity : 0,
                ease: "easeInOut",
              }}
            />
          </svg>
          <span
            className="shrink-0 font-mono text-[10px] uppercase tracking-wider"
            style={{ color: isSelected || hovered ? meta.accent : "#64748b" }}
          >
            {isSelected ? "ARMED" : hovered ? "LIVE" : "IDLE"}
          </span>
        </div>
      </motion.button>
    </div>
  );
}

export function AgentSwitcher({
  value,
  onChange,
  className = "",
}: AgentSwitcherProps) {
  return (
    <section
      aria-label="Select AI Agent"
      className={["obsidian-glass rounded-2xl p-4 sm:p-5", className].join(" ")}
    >
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-400/90">
            Specialist Fleet
          </p>
          <h2 className="text-sm font-medium text-slate-200">
            Select AI Agent — All 8 Specialists
          </h2>
        </div>
        <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-cyan-300">
          Live Telemetry
        </span>
      </div>

      {/* All 8 specialists visible simultaneously — zero nested scrollbar */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {ALL_DOMAINS.map((meta, idx) => (
          <MagneticAgentCard
            key={meta.domain}
            meta={meta}
            index={idx}
            isSelected={meta.domain === value}
            onSelect={() => onChange(meta.domain)}
          />
        ))}
      </div>
    </section>
  );
}
