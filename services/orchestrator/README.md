# Orchestrator

Python FastAPI service that owns run lifecycle, specialist routing, the
human approval gate, persistence in MongoDB, and turn streaming over Redis.
See `docs/adr/0001-architecture.md` at the repository root for the decision
record.

## Layout (Slices 2–4)

- `app/main.py` — FastAPI app: run endpoints, SSE, `/healthz`, `/readyz`
  (Slice 1 `/health` and `/ready` aliases kept).
- `app/db.py` — Motor + Redis clients, run persistence, event publishing
  (pub/sub + capped stream), `init_indexes_and_seed()`.
- `app/config.py` — environment settings; replay by default, live fails
  closed without the selected provider's credentials.
- `app/llm/` — provider-agnostic adapter: `replay` fixtures for all 8
  domains, OpenAI, Anthropic, and local OpenAI-compatible endpoints.
- `app/agents/` — the 8 read-only specialists and the supervisor router.
- `app/logging_config.py` — structured JSON logs with secret scrubbing.
- `app/telemetry.py` — OpenTelemetry tracing (OTLP export opt-in).

## API

| Endpoint | Purpose |
| --- | --- |
| `POST /api/v1/runs` | Start a run. `202` queued, or `201` settled with `"wait": true`. Omit `domain` to auto-route by keyword. |
| `GET /api/v1/runs` | Run history from MongoDB (`domain`, `status`, `limit`, `offset`). |
| `GET /api/v1/runs/{runId}` | One run with turns and events. |
| `GET /api/v1/runs/{runId}/events` | SSE stream; catch-up from MongoDB, then live from Redis. Supports `Last-Event-ID` / `?afterSeq=`. |
| `GET /api/v1/runs/{runId}/approval` | Signed dry-run diff + live signature verification + decision. |
| `POST /api/v1/runs/{runId}/approve` | Operator/admin only. Verifies signature, records immutable decision, resumes (simulated execution). |
| `POST /api/v1/runs/{runId}/reject` | Operator/admin only. Records immutable decision, cancels execution. |
| `POST /api/v1/auth/dev-token` | Local demo JWTs, only when `AUTH_ALLOW_DEV_TOKENS=true`. |
| `GET /healthz` | Liveness, active LLM mode/provider/model. |
| `GET /readyz` | Readiness: live MongoDB ping + Redis ping, `503` when either is down. |

Runs with proposed actions park in `awaiting_approval` behind an
HMAC-SHA256 signed dry-run diff (`app/policy.py`). Every proposed action
is forced to `requiresApproval: true` by the supervisor, whatever the
model returned. Approval verifies the signature, writes an immutable
`approval_decisions` record (unique per run), and resumes into the
simulated executor; rejection cancels. Auth is HS256 JWT or signed
`X-Actor`/`X-Role`/`X-Signature` headers (`app/auth.py`); viewers cannot
decide. Live mode refuses dev signing secrets and dev tokens.

## Run it

From the repository root, with MongoDB and Redis up (`make infra-deps`):

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e services/orchestrator
PYTHONPATH=.:services/orchestrator python3 -m app.db
PYTHONPATH=. LLM_MODE=replay python3 -m uvicorn app.main:app \
  --app-dir services/orchestrator --host 127.0.0.1 --port 8000
```

`LLM_MODE=replay` is the default. For live mode set `LLM_MODE=live`,
`LLM_PROVIDER=openai|anthropic|local`, and the matching key/model
variables from `.env.example`.
