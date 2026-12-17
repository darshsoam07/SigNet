# ADR 0001 — Platform architecture: Next.js, FastAPI, MongoDB, Redis, replay-first LLM

- **Status:** Accepted
- **Date:** 2026-12-17
- **Slice:** 1 (foundation)

## Context

The Signet coordinates eight specialist agents —
`ci_cd`, `cloud_infra`, `code_analysis`, `security_scanning`,
`container_orchestration`, `performance_monitoring`, `load_testing` and
`incident_response`. Each agent works in turns: it observes a system,
summarises what it found, and proposes actions. Some proposed actions mutate
real infrastructure, so a human approval gate is a product requirement, not a
feature to add later: a run parks in `awaiting_approval` and nothing is
applied until a person approves it.

Three forces shape the architecture:

1. **Two natural runtimes.** The operator experience is a web application;
   agent orchestration is long-running, streaming, Python-shaped work
   (provider SDKs, evaluation tooling, data handling). Forcing either side
   into the other's runtime would tax every later slice.
2. **Heterogeneous, evolving records.** Runs, turns, proposed actions,
   approvals and per-domain evidence differ by specialist and will change as
   domains mature. The record shape is document-shaped and append-heavy.
3. **Live feedback with a durable record.** Operators watch turns stream in
   as agents work, but the stream is a view, not the truth: if a browser
   disconnects, the run's history must still be complete and queryable.

A fourth force is about trust and cost: an agent platform that calls a live
LLM by default is non-deterministic in tests, expensive in development, and
unusable offline. The default execution mode must be safe and reproducible,
with live calls as a deliberate opt-in.

## Decision

### Split of responsibilities

```text
┌──────────────────────────────┐        ┌───────────────────────────────┐
│ apps/web                     │  HTTP  │ services/orchestrator         │
│ Next.js App Router + TS      │ ─────► │ Python FastAPI + Pydantic     │
│ Operator UI, approval gate   │ ◄───── │ Runs, turns, agent routing,   │
│                              │ stream │ approval enforcement          │
└──────────────────────────────┘        └───────┬───────────────┬───────┘
                                                │               │
                                          ┌─────▼─────┐   ┌─────▼─────┐
                                          │  MongoDB  │   │   Redis   │
                                          │  Records  │   │ Streaming │
                                          │  (truth)  │   │ + queues  │
                                          └───────────┘   └───────────┘
```

- **`apps/web` — Next.js App Router + TypeScript.** Owns the operator
  experience: starting runs, watching turns arrive, and approving or
  rejecting proposed actions. It holds no agent logic and no direct database
  access; every read and write goes through the orchestrator. Server
  components render run state, client components handle the live stream and
  the approval interaction.
- **`services/orchestrator` — Python FastAPI + Pydantic.** Owns the domain:
  run lifecycle (`queued → running → awaiting_approval → done | failed`),
  routing a run to its specialist, enforcing the approval gate, persisting
  every turn, and publishing turn events for streaming. It is the only
  service that talks to MongoDB, Redis and any LLM provider. Pydantic models
  validate every boundary crossing, starting with the shared contracts.
- **`packages/contracts` — one contract, two languages.** `schemas.ts` and
  `schemas.py` define identical contracts: the eight `AgentDomain` values,
  `RunStatus`, `ProposedAction` and `AgentTurn { runId, domain, status,
  summary, proposedActions }`. Wire format is camelCase in both languages.
  The two files change together in the same commit, and
  `scripts/check_contract_parity.py` fails the build when they drift.
- **MongoDB — persistence, the source of truth.** Runs, turns, proposed
  actions, approval decisions and domain evidence are stored as documents.
  The document shape fits per-domain evidence without a migration per
  specialist, and append-heavy turn history is a natural fit. If Redis is
  flushed, nothing of record is lost.
- **Redis — streaming and coordination, never the record.** Turn events are
  published for live delivery to the web app, and Redis carries the
  short-lived coordination state (queues, locks, presence) that must be fast
  and may be rebuilt. Anything an operator might audit later belongs in
  MongoDB, not Redis.

### `LLM_MODE=replay` is the default

The orchestrator reads `LLM_MODE` from the environment, and every default in
the repository — `.env.example`, `infra/docker-compose.yml`, the Makefile —
sets it to `replay`:

- **`replay` (default):** agent turns come from deterministic recorded
  responses. No provider key is required, no external call is made, tests
  are reproducible, and the whole platform runs offline. This is the mode
  for development, CI, demos and evaluation.
- **`live` (explicit opt-in):** turns come from a real LLM provider. Setting
  `LLM_MODE=live` without `OPENAI_API_KEY` is a startup error, not a runtime
  surprise: the orchestrator refuses to boot rather than silently falling
  back. There is no implicit path from a fresh clone to a billed API call.

Replay is not a mock that bypasses the platform: recorded turns flow through
the same contracts, persistence, streaming and approval gate as live turns,
so what is tested in replay is what runs in live.

### Local topology

`infra/docker-compose.yml` runs four services — `web`, `orchestrator`,
`mongodb`, `redis` — on one network, each with a healthcheck, named volumes
for MongoDB and Redis data, and host ports bound to `127.0.0.1` only. The web
service starts after the orchestrator is healthy; the orchestrator starts
after MongoDB and Redis are healthy. MongoDB and Redis run without
authentication in this local stack, which is acceptable only because their
ports never leave the loopback interface; any shared or deployed environment
must add credentials and TLS before exposure.

## Consequences

**Positive**

- Each runtime does the work it is best at, and the contract package keeps
  the seam between them explicit and checked.
- The approval gate lives in one place (the orchestrator), so no client can
  bypass it.
- A fresh clone boots the full stack with `make infra-up` and makes zero
  external calls; CI and local development are deterministic.
- MongoDB absorbs per-domain evidence shapes without schema churn; Redis
  keeps streaming latency off the database.

**Negative / accepted costs**

- Two languages mean two dependency trees, two test runners, and contract
  parity that must be maintained by discipline plus the parity script.
- Document storage defers some integrity guarantees to the orchestrator's
  Pydantic validation; there is no relational constraint net underneath.
- Replay fixtures must be maintained as domains evolve, or replay coverage
  silently thins while tests stay green.

**Explicitly out of scope for Slice 1**

Agent implementations, run execution, streaming endpoints, authentication,
and any deployed-environment infrastructure. Slice 1 delivers the monorepo,
contracts, this decision, and the Compose stack with healthchecks — the
foundation those later slices build on.
