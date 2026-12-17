# Pre-live verification record

What was proven, where, and what remains for a machine with Docker and
Chrome. Replay mode throughout: deterministic, zero LLM cost.

## Proven in the build sandbox (2026-12-17)

The sandbox has no Docker, kubectl, Terraform or Chrome binaries, so the
integrated checks ran against the real servers with in-memory
MongoDB/Redis substitutes (mongomock-motor + fakeredis) — same FastAPI
app, same Next.js standalone build, same `scripts/verify_stack.py` you
run against Compose. All 21 checks passed:

- `init_indexes_and_seed()` twice back-to-back: idempotent, 8
  specialists seeded, compound indexes on all four collections.
- `/healthz` ok (replay), `/readyz` mongo+redis ok, web `/api/health`
  ok, all 8 `/agents/<domain>` routes 200.
- One run per domain (ci_cd → incident_response): every run halted in
  `awaiting_approval` with a signed dry-run digest.
- `signatureValid: true`; viewer approve → 403; operator approval →
  `done`; second decision → 409 (immutable); rejection → `failed`.
- SSE frames ordered seq 1–7 through the approval.
- Fake API key in env and prompt: absent from JSON logs. This check
  also exposed that prompts persisted verbatim in MongoDB — fixed:
  prompts are secret-scrubbed before persistence, with a regression
  test.
- `scripts/smoke-test.sh` (bash/curl/jq, env-overridable paths/headers)
  passed all 17 checks against the same stack, including the
  `expectedDigest` pin: approving with a tampered digest returns 409,
  and the approval drawer now pins the reviewed digest on every
  decision.
- Quality gates: pytest 56 passed, Vitest 14 passed, lint clean,
  typecheck clean, Next build clean, contract parity OK.
- Token-spend cap added for the live switch: `TOKEN_SPEND_CAP_PER_RUN`
  (0 = unlimited); exceeding it fails the run before the approval gate
  while spend is still recorded in `token_spend`.

## NOT RUN here — run on your machine

```bash
make up
./scripts/smoke-test.sh
make verify
docker compose --env-file .env -f infra/docker-compose.yml exec orchestrator python -m app.db
docker compose --env-file .env -f infra/docker-compose.yml exec orchestrator python -m app.db
```

Browser audit (Chrome DevTools), still owed:

1. Performance + Rendering tabs while scrolling the pinned hero and
   streaming SSE logs; navigate between `/agents/<domain>` routes and
   confirm no duplicate ScrollTrigger instances accumulate
   (`gsap.context()` revert on unmount).
2. `prefers-reduced-motion: reduce` (Rendering tab emulation): static
   scene frame, no pinned scrub.
3. Background the tab mid-run: canvas animation pauses
   (`visibilitychange`), resumes on return.
4. Force WebGL failure (disable hardware acceleration): pure CSS
   layered-ring fallback renders, console usable.
5. Console: zero React hydration warnings; canvas mounts client-side
   only (`ssr: false`).
6. Approval drawer: amber lock state in `awaiting_approval`, verified
   cyan after approval, crimson after rejection; record the short
   screen capture for the README here.

CI / release, still owed:

1. Push a clean branch; confirm all four CI jobs pass (frontend,
   backend, SonarQube with `SONAR_TOKEN`/`SONAR_HOST_URL` secrets set,
   image builds). Tag `v0.1.0` only after green.
2. Non-production live switch: set `LLM_MODE=live`, one provider key,
   real `APPROVAL_SIGNING_SECRET`/`AUTH_JWT_SECRET`,
   `AUTH_ALLOW_DEV_TOKENS=false`, `TOKEN_SPEND_CAP_PER_RUN` to a hard
   cap, and strict read-only cloud/Git tokens. Approved actions still
   execute simulated only — no real mutation path exists yet.
