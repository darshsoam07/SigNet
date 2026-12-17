# Signet

*Eight DevOps agents. Nothing ships without your seal.*

An observable, human-gated multi-agent DevOps platform built with
Next.js App Router, Python FastAPI, MongoDB, and Redis. A typed
supervisor router delegates to eight read-only specialist agents,
deterministic offline replay (`LLM_MODE=replay`) makes every run
reproducible at zero LLM cost, an HMAC-SHA256 signed approval gate
halts mutating actions for human sign-off, and a 3D motion-infused
operator console streams it all live over SSE.

## Architecture Overview

![Architecture: Next.js console, FastAPI supervisor, policy gate, specialists, MongoDB, Redis](docs/assets/architecture.svg)

Boundaries (recorded in [ADR 0001](docs/adr/0001-architecture.md)):
the web app never touches the database; the orchestrator is the only
service talking to MongoDB, Redis, and any LLM; MongoDB is the record,
Redis is streaming/coordination only; `awaiting_approval` is the human
gate; `LLM_MODE=replay` is the default everywhere and live mode fails
closed without real secrets.

## Monorepo Layout

![Monorepo layout: apps/web, services/orchestrator, packages/contracts, infra, docs/adr, scripts/smoke-test.sh](docs/assets/monorepo-layout.svg)

| Path | Contents |
| --- | --- |
| `apps/web` | Next.js App Router + TypeScript console, 3D depth scene |
| `services/orchestrator` | Python FastAPI service, supervisor router, LLM adapters, policy gate |
| `packages/contracts` | Shared Pydantic (`schemas.py`) and TypeScript (`schemas.ts`) contracts, kept identical by a parity check |
| `infra/` | Docker Compose, multi-stage Dockerfiles, Kubernetes manifests, Terraform module |
| `docs/adr/` | Architecture Decision Records |
| `docs/RUNBOOK.md` | Operations: startup, index-init, lint, typecheck, tests |
| `docs/VERIFICATION.md` | Pre-live verification record: proven vs. still owed |
| `scripts/smoke-test.sh` | End-to-end health, replay, RBAC and HMAC verification |

## Core Engineering Highlights

### 1. Typed Supervisor Router & 8 Specialist Agents

Every request passes through a typed supervisor router backed by
matching Pydantic and TypeScript contracts (`AgentTurn`, and
`RunStatus`: `queued`, `running`, `awaiting_approval`, `done`,
`failed`). The supervisor classifies the prompt (or accepts an
explicit domain), delegates to one read-only specialist, validates the
returned turn, records token spend, and publishes every state change
as a sequenced SSE event via Redis.

| Domain Key | Scope |
| --- | --- |
| `ci_cd` | Pipeline diagnostics, workflow optimization, and bottleneck checks |
| `cloud_infra` | Cloud resource audits, scaling posture, and cost reviews |
| `code_analysis` | Static analysis findings, maintainability checks, and code metrics |
| `security_scanning` | Vulnerability inspection, compliance posture, and remediation diffs |
| `container_orchestration` | Workload health, replica scaling proposals, and manifest checks |
| `performance_monitoring` | Telemetry anomaly detection and latency investigation |
| `load_testing` | Stress-test scenario generation and saturation analysis |
| `incident_response` | Alert triage, root-cause synthesis, and post-incident timelines |

A provider-agnostic adapter supports OpenAI, Anthropic, and local
OpenAI-compatible endpoints, while `LLM_MODE=replay` serves
deterministic fixtures across all 8 domains for zero-cost local
development and CI runs. A per-run token cap
(`TOKEN_SPEND_CAP_PER_RUN`) fails runs that exceed it before they
reach the approval gate, with spend always recorded in `token_spend`.

### 2. Cryptographic Approval Gate & RBAC

- **Read-only by default:** specialists only analyze. Analysis streams
  immediately over SSE; the supervisor forces
  `requiresApproval: true` on every proposed action, whatever the
  model returned.
- **Halted mutations:** proposed actions (scaling deployments, opening
  PRs, modifying infrastructure, …) are classified fail-closed,
  rendered into a unified dry-run diff, signed with HMAC-SHA256, and
  parked in `awaiting_approval`. Nothing mutating is written before
  sign-off.
- **Role-enforced sign-off:** FastAPI validates HS256 JWTs (or signed
  `X-Actor`/`X-Role`/`X-Signature` headers) for `viewer`, `operator`,
  and `admin`. Viewers get HTTP 403; the decider pins the SHA-256
  digest they reviewed (`expectedDigest`) and a mismatch — or any
  tampering with the stored diff — is refused with 409. Every decision
  is an immutable, insert-only record in MongoDB's
  `approval_decisions` collection (unique per run; a second decision
  conflicts).
- **Honest execution boundary:** approval currently resumes into a
  simulated executor recorded in `tool_invocations`
  (`executed_simulated`). No real PR, scaling, or infrastructure
  mutation is performed in any mode yet.

### 3. 3D Motion-Infused Operator Console

- **Reactive 3D depth background (`AgentDepthCanvas`):** client-only
  (`ssr: false`) Three.js isometric ring, depth tunnel, particle grid,
  and supervisor core with eight orbiting specialist nodes, inspired
  by GetLayers AI. Camera tilt and emissive color follow the active
  domain and live run state: cyan idle/done, pulsing indigo running,
  amber lock ring in `awaiting_approval`, crimson failed.
- **Component & scroll choreography:** shadcn-compatible Watermelon UI
  components (agent switcher, status picker, step indicator, morphing
  action button, glass data table, approval drawer with copyable
  `0x…` digest pill and live signature-verification badge) combined
  with GSAP + ScrollTrigger pinned/scrubbed depth reveals scoped
  inside `gsap.context()` with cleanup on unmount. All interactive
  components carry WAI-ARIA keyboard support.
- **Built-in resilience:** `devicePixelRatio` capped at 2, animation
  pauses when the tab is hidden, `prefers-reduced-motion` renders a
  static frame with no pinned scrubbing, and WebGL failure falls back
  to pure CSS layered depth rings.

## Quick Start

### 1. Configure environment

```bash
cp .env.example .env
```

Keep `LLM_MODE=replay` in `.env` to run all 8 specialist agents
without external API keys.

### 2. Boot the stack

```bash
make up
# equivalent:
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
```

- Next.js console: <http://127.0.0.1:3000> (any `/agents/<domain>` route)
- FastAPI orchestrator: <http://127.0.0.1:8000>
- Probes: `/healthz` (liveness) and `/readyz` (live MongoDB + Redis pings)

Host ports bind to loopback only; MongoDB and Redis are unauthenticated
in the local Compose stack and must not be exposed as-is.

### 3. Verify end-to-end wiring

```bash
./scripts/smoke-test.sh
```

Covers `/readyz` (MongoDB + Redis), the web console, replay runs
across all 8 domains halting at the approval gate, HMAC signature
verification, viewer RBAC rejection (403), tampered-digest rejection
(409), operator approval, immutable second-decision conflict, and
clean rejection. `make verify` runs the same checks via the Python
harness.

## Persistence & Observability

- **MongoDB** collections `runs`, `tool_invocations`, `token_spend`,
  `approval_decisions`, and the seeded `specialist_agents` catalog,
  initialized by the idempotent `init_indexes_and_seed()` routine
  (compound indexes; unique `decisionId` and `runId` on decisions).
  Prompts are secret-scrubbed before persistence.
- **Redis** carries ephemeral run-event pub/sub plus capped streams
  backing real-time SSE, with MongoDB catch-up on reconnect.
- **Telemetry & hygiene:** structured JSON logging with secret
  redaction by key and value pattern, OpenTelemetry tracing (OTLP
  export opt-in), non-root multi-stage container builds with
  healthchecks, Kubernetes baseline manifests, a Terraform module
  skeleton, and GitHub Actions CI (lint, typecheck, pytest + Vitest,
  SonarQube static analysis, container image build checks).

## Tests

```bash
make test        # contract parity + pytest (replay) + Vitest
npm run lint
npm run typecheck
```

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for the full operations
runbook and [docs/VERIFICATION.md](docs/VERIFICATION.md) for what has
been proven and what remains before live LLM keys.

## License

MIT License. See [LICENSE](LICENSE) for details.
