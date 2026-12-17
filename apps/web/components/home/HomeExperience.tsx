"use client";

import type { AgentDomain } from "@signet/contracts";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import { useLayoutEffect, useRef, useState } from "react";

import { RunConsole } from "@/components/console/RunConsole";
import { AgentTopology } from "@/components/topology/AgentTopology";
import { AgentSwitcher } from "@/components/ui/agent-switcher";
import { Badge } from "@/components/ui/badge";
import { DOMAIN_META, type SceneStatus } from "@/lib/domains";

// 3D scene is client-only WebGL: never server-rendered.
const AgentDepthCanvas = dynamic(
  () => import("@/components/scene/AgentDepthCanvas"),
  {
    ssr: false,
    loading: () => (
      <div aria-hidden="true" className="telemetry-grid h-full w-full" />
    ),
  },
);

interface HomeExperienceProps {
  initialDomain: AgentDomain;
}

/**
 * Page composition with GSAP ScrollTrigger depth reveals:
 * hero overview -> 8-agent topology band -> live SSE console ->
 * MongoDB run history (inside the console). All animation lives in a
 * gsap.context() scoped to this root and reverts on unmount; reduced
 * motion disables pinning/scrubbing entirely.
 */
export function HomeExperience({ initialDomain }: HomeExperienceProps) {
  const [domain, setDomain] = useState<AgentDomain>(initialDomain);
  const [status, setStatus] = useState<SceneStatus>("idle");
  const rootRef = useRef<HTMLDivElement>(null);
  const meta = DOMAIN_META[domain];

  useLayoutEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Hero: pinned, scrubbed depth reveal — scene scales and
        // recedes while the headline layers separate.
        gsap
          .timeline({
            scrollTrigger: {
              trigger: ".hero-section",
              start: "top top",
              end: "+=55%",
              scrub: 0.6,
              pin: true,
              anticipatePin: 1,
            },
          })
          .to(".hero-scene", { scale: 1.18, opacity: 0.35, ease: "none" }, 0)
          .to(".hero-copy", { y: -64, opacity: 0.25, ease: "none" }, 0)
          .to(".hero-telemetry", { y: 40, opacity: 0, ease: "none" }, 0);

        // Section reveals as they enter the viewport.
        gsap.utils.toArray<HTMLElement>(".reveal-section").forEach((section) => {
          gsap.fromTo(
            section,
            { opacity: 0, y: 56 },
            {
              opacity: 1,
              y: 0,
              duration: 0.9,
              ease: "power3.out",
              scrollTrigger: {
                trigger: section,
                start: "top 82%",
                toggleActions: "play none none reverse",
              },
            },
          );
        });

        // Topology band parallax drift.
        gsap.fromTo(
          ".topology-band",
          { y: 30 },
          {
            y: -30,
            ease: "none",
            scrollTrigger: {
              trigger: ".topology-band",
              start: "top bottom",
              end: "bottom top",
              scrub: 0.8,
            },
          },
        );
      });
      return () => mm.revert();
    }, rootRef);
    return () => ctx.revert();
  }, []);

  return (
    <div ref={rootRef}>
      <section className="hero-section relative overflow-hidden">
        <div className="telemetry-grid pointer-events-none absolute inset-0" />
        <div className="hero-scene pointer-events-none absolute inset-0 opacity-90">
          <AgentDepthCanvas domain={domain} status={status} className="h-full w-full" />
        </div>
        <div className="relative mx-auto grid max-w-6xl gap-8 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:pb-24 lg:pt-20">
          <div className="hero-copy">
            <Badge variant="indigo" className="mb-5">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Read-only agents · human approval gate
            </Badge>
            <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              Eight DevOps specialists.
              <span className="text-glow-cyan block bg-gradient-to-r from-electric-cyan via-sky-300 to-electric-indigo bg-clip-text text-transparent">
                One supervisor. Zero unapproved changes.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Pick a specialist, describe the problem, and watch the run
              stream live. Every proposed action parks in{" "}
              <span className="font-medium text-status-awaiting-approval">
                awaiting_approval
              </span>{" "}
              until a human decides.
            </p>
            <p className="hero-telemetry mt-6 font-mono text-xs text-muted-foreground">
              active_node={domain} · status={status} · llm_mode=replay ·
              transport=sse · store=mongodb · bus=redis
            </p>
          </div>

          <div className="glass relative rounded-xl p-4">
            <h2 className="mb-3 px-1 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Select AI agent
            </h2>
            <AgentSwitcher value={domain} onChange={setDomain} />
            <p className="mt-3 px-1 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{meta.role}</span>{" "}
              — {meta.tagline}
            </p>
          </div>
        </div>
      </section>

      <section className="reveal-section mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">
              Supervisor topology
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              The router delegates to one read-only specialist per run. Select
              a node to open its route.
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            nodes=9 · edges=8 · gate=human
          </span>
        </div>
        <div className="topology-band">
          <AgentTopology
            activeDomain={domain}
            status={status}
            onSelect={setDomain}
          />
        </div>
      </section>

      <section className="reveal-section mx-auto max-w-6xl px-5 py-10 pb-24 sm:px-8">
        <div className="mb-4">
          <h2 className="text-2xl font-semibold tracking-tight">
            Live execution console
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Runs execute on the FastAPI orchestrator, persist in MongoDB and
            stream back over SSE via Redis.
          </p>
        </div>
        <RunConsole
          domain={domain}
          onStatusChange={setStatus}
          onDomainChange={setDomain}
        />
      </section>
    </div>
  );
}
