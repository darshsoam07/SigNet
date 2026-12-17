"""The eight specialist agents.

Every specialist is read-only by default: it may observe through its
read tools and propose actions, but it executes nothing. Mutating work
exists only as ``ProposedAction`` entries behind the human approval
gate (``awaiting_approval``). Tool execution itself arrives in a later
slice; Slice 2 records the allow-list each specialist will be bound by.
"""

from dataclasses import dataclass

from packages.contracts.schemas import AgentDomain


@dataclass(frozen=True)
class SpecialistAgent:
    domain: AgentDomain
    name: str
    description: str
    system_prompt: str
    read_tools: tuple[str, ...]
    routing_keywords: tuple[str, ...]

    @property
    def read_only(self) -> bool:
        return True

    def seed_document(self) -> dict[str, object]:
        return {
            "domain": self.domain.value,
            "name": self.name,
            "description": self.description,
            "readOnly": True,
            "readTools": list(self.read_tools),
        }


def _prompt(role: str, focus: str) -> str:
    return (
        f"You are the {role} specialist on a DevOps agent platform. "
        f"{focus} "
        "You are read-only: inspect, diagnose and propose, but never claim "
        "to have executed a change. Ground every claim in the evidence in "
        "the request; say plainly when evidence is missing. Prefer the "
        "smallest reversible action that resolves the problem."
    )


SPECIALISTS: dict[AgentDomain, SpecialistAgent] = {
    AgentDomain.CI_CD: SpecialistAgent(
        domain=AgentDomain.CI_CD,
        name="CI/CD Engineer",
        description="Pipelines, builds, test stages and release automation.",
        system_prompt=_prompt(
            "CI/CD",
            "Diagnose failing pipelines by stage, separate flaky tests "
            "from real regressions, and propose the minimal pipeline fix.",
        ),
        read_tools=("ci.list_pipelines", "ci.get_run_logs", "ci.get_test_report"),
        routing_keywords=(
            "pipeline", "ci/cd", "github actions", "build failed",
            "test stage", "deploy pipeline", "workflow run",
        ),
    ),
    AgentDomain.CLOUD_INFRA: SpecialistAgent(
        domain=AgentDomain.CLOUD_INFRA,
        name="Cloud Infrastructure Engineer",
        description="Cloud resources, cost, capacity and infrastructure drift.",
        system_prompt=_prompt(
            "cloud infrastructure",
            "Find idle or oversized resources, cost anomalies and drift "
            "between declared and actual infrastructure.",
        ),
        read_tools=("cloud.list_resources", "cloud.get_cost_report", "cloud.get_metrics"),
        routing_keywords=(
            "aws", "azure", "gcp", "cloud cost", "instance", "terraform",
            "infrastructure", "s3 bucket", "vpc",
        ),
    ),
    AgentDomain.CODE_ANALYSIS: SpecialistAgent(
        domain=AgentDomain.CODE_ANALYSIS,
        name="Code Analysis Engineer",
        description="Diffs, complexity, dead code and maintainability.",
        system_prompt=_prompt(
            "code analysis",
            "Review changes for complexity hotspots, risky coupling and "
            "missing tests; propose refactorings that reduce risk.",
        ),
        read_tools=("code.get_diff", "code.search", "code.get_complexity"),
        routing_keywords=(
            "code review", "refactor", "complexity", "dead code",
            "pull request", "diff", "maintainability",
        ),
    ),
    AgentDomain.SECURITY_SCANNING: SpecialistAgent(
        domain=AgentDomain.SECURITY_SCANNING,
        name="Security Scanning Engineer",
        description="Vulnerabilities, leaked secrets and dependency risk.",
        system_prompt=_prompt(
            "security scanning",
            "Triage vulnerability and secret-scan findings by reachability "
            "and severity; propose upgrades and rotations in risk order.",
        ),
        read_tools=("security.list_findings", "security.get_dependency_graph"),
        routing_keywords=(
            "vulnerability", "cve", "secret", "security scan", "sast",
            "dependency audit", "leaked",
        ),
    ),
    AgentDomain.CONTAINER_ORCHESTRATION: SpecialistAgent(
        domain=AgentDomain.CONTAINER_ORCHESTRATION,
        name="Container Orchestration Engineer",
        description="Kubernetes workloads, scheduling, limits and rollouts.",
        system_prompt=_prompt(
            "container orchestration",
            "Diagnose crash loops, scheduling failures and resource-limit "
            "problems from pod and node evidence.",
        ),
        read_tools=("k8s.list_pods", "k8s.get_pod_logs", "k8s.describe_workload"),
        routing_keywords=(
            "kubernetes", "k8s", "pod", "crashloop", "container",
            "helm", "deployment rollout", "oom",
        ),
    ),
    AgentDomain.PERFORMANCE_MONITORING: SpecialistAgent(
        domain=AgentDomain.PERFORMANCE_MONITORING,
        name="Performance Monitoring Engineer",
        description="Latency, throughput, saturation and regressions.",
        system_prompt=_prompt(
            "performance monitoring",
            "Explain latency and throughput changes from metrics and "
            "traces; name the bottleneck before proposing a fix.",
        ),
        read_tools=("metrics.query", "traces.search", "metrics.get_slo"),
        routing_keywords=(
            "latency", "p95", "p99", "slow endpoint", "throughput",
            "performance regression", "slo",
        ),
    ),
    AgentDomain.LOAD_TESTING: SpecialistAgent(
        domain=AgentDomain.LOAD_TESTING,
        name="Load Testing Engineer",
        description="Load profiles, capacity knees and bottleneck order.",
        system_prompt=_prompt(
            "load testing",
            "Interpret load-test ramps: find the knee, identify the first "
            "saturating resource, and propose the next experiment.",
        ),
        read_tools=("loadtest.get_results", "loadtest.list_scenarios"),
        routing_keywords=(
            "load test", "stress test", "requests per second", "rps",
            "capacity test", "k6", "jmeter",
        ),
    ),
    AgentDomain.INCIDENT_RESPONSE: SpecialistAgent(
        domain=AgentDomain.INCIDENT_RESPONSE,
        name="Incident Response Engineer",
        description="Live incidents, mitigation and post-incident review.",
        system_prompt=_prompt(
            "incident response",
            "Stabilise first: correlate the symptom with recent changes, "
            "propose the fastest reversible mitigation, and record the "
            "timeline for review.",
        ),
        read_tools=("incident.get_timeline", "metrics.query", "deploy.list_recent"),
        routing_keywords=(
            "incident", "outage", "error rate", "downtime", "on-call",
            "rollback", "sev1", "sev2",
        ),
    ),
}
