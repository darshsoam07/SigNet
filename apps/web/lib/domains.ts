import type { AgentDomain, RunStatus } from "@signet/contracts";
import {
  Activity,
  Boxes,
  Cloud,
  Code2,
  Gauge,
  GitBranch,
  ShieldCheck,
  Siren,
  type LucideIcon,
} from "lucide-react";

export interface DomainMeta {
  domain: AgentDomain;
  label: string;
  role: string;
  tagline: string;
  icon: LucideIcon;
  /** Accent used by the 3D scene and topology for this specialist. */
  accent: string;
  samplePrompt: string;
  readTools: string[];
}

export const DOMAIN_META: Record<AgentDomain, DomainMeta> = {
  ci_cd: {
    domain: "ci_cd",
    label: "CI/CD",
    role: "CI/CD Engineer",
    tagline: "Pipelines, builds, test stages and release automation.",
    icon: GitBranch,
    accent: "#22d3ee",
    samplePrompt:
      "The pipeline build failed at the test stage in GitHub Actions while lint passed. Is this a flaky test or a regression?",
    readTools: ["ci.list_pipelines", "ci.get_run_logs", "ci.get_test_report"],
  },
  cloud_infra: {
    domain: "cloud_infra",
    label: "Cloud Infra",
    role: "Cloud Infrastructure Engineer",
    tagline: "Cloud resources, cost, capacity and infrastructure drift.",
    icon: Cloud,
    accent: "#38bdf8",
    samplePrompt:
      "AWS cloud cost for two always-on instances keeps climbing at low CPU. Where is the idle spend?",
    readTools: ["cloud.list_resources", "cloud.get_cost_report", "cloud.get_metrics"],
  },
  code_analysis: {
    domain: "code_analysis",
    label: "Code Analysis",
    role: "Code Analysis Engineer",
    tagline: "Diffs, complexity, dead code and maintainability.",
    icon: Code2,
    accent: "#a78bfa",
    samplePrompt:
      "Code review this pull request diff: where is the complexity concentrated and what refactor reduces risk?",
    readTools: ["code.get_diff", "code.search", "code.get_complexity"],
  },
  security_scanning: {
    domain: "security_scanning",
    label: "Security",
    role: "Security Scanning Engineer",
    tagline: "Vulnerabilities, leaked secrets and dependency risk.",
    icon: ShieldCheck,
    accent: "#f472b6",
    samplePrompt:
      "Security scan found a high-severity CVE and a leaked secret in a test fixture. Triage by reachability.",
    readTools: ["security.list_findings", "security.get_dependency_graph"],
  },
  container_orchestration: {
    domain: "container_orchestration",
    label: "Containers",
    role: "Container Orchestration Engineer",
    tagline: "Kubernetes workloads, scheduling, limits and rollouts.",
    icon: Boxes,
    accent: "#818cf8",
    samplePrompt:
      "Kubernetes pods are in CrashLoopBackOff with OOM kills after the rollout. What limits should change?",
    readTools: ["k8s.list_pods", "k8s.get_pod_logs", "k8s.describe_workload"],
  },
  performance_monitoring: {
    domain: "performance_monitoring",
    label: "Performance",
    role: "Performance Monitoring Engineer",
    tagline: "Latency, throughput, saturation and regressions.",
    icon: Activity,
    accent: "#34d399",
    samplePrompt:
      "p95 latency doubled on the slow endpoint after the last deploy. Name the bottleneck before proposing a fix.",
    readTools: ["metrics.query", "traces.search", "metrics.get_slo"],
  },
  load_testing: {
    domain: "load_testing",
    label: "Load Testing",
    role: "Load Testing Engineer",
    tagline: "Load profiles, capacity knees and bottleneck order.",
    icon: Gauge,
    accent: "#fbbf24",
    samplePrompt:
      "Load test ramp in k6 holds latency to about 800 rps then queues. What saturates first?",
    readTools: ["loadtest.get_results", "loadtest.list_scenarios"],
  },
  incident_response: {
    domain: "incident_response",
    label: "Incident",
    role: "Incident Response Engineer",
    tagline: "Live incidents, mitigation and post-incident review.",
    icon: Siren,
    accent: "#fb7185",
    samplePrompt:
      "Incident: error rate spiked five minutes after deploy. Stabilise first — is rollback the fastest mitigation?",
    readTools: ["incident.get_timeline", "metrics.query", "deploy.list_recent"],
  },
};

export const STATUS_LABEL: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  awaiting_approval: "Awaiting approval",
  done: "Done",
  failed: "Failed",
};

/** Scene/UI state: a run status, or idle before any run starts. */
export type SceneStatus = RunStatus | "idle";

export const STATUS_ACCENT: Record<SceneStatus, string> = {
  idle: "#22d3ee",
  queued: "#94a3b8",
  running: "#818cf8",
  awaiting_approval: "#f59e0b",
  done: "#22d3ee",
  failed: "#fb7185",
};
