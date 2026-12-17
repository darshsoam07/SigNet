# Runbook — Signet

Final runbook for Slices 1–5. All commands run from the repository root
unless stated otherwise. Default mode is `LLM_MODE=replay` everywhere:
no LLM API key is needed and no live provider is called.

## 1. Full stack startup (Docker Compose)

```bash
cd signet
cp .env.example .env
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
docker compose --env-file .env -f infra/docker-compose.yml ps
curl -fsS http://127.0.0.1:8000/healthz
curl -fsS http://127.0.0.1:8000/readyz
curl -fsS http://127.0.0.1:3000/api/health
```

Open <http://127.0.0.1:3000>. Stop with:

```bash
docker compose --env-file .env -f infra/docker-compose.yml down
```

Named volumes (`signet_mongodb_data`,
`signet_redis_data`) survive `down`; add `-v` to wipe them.

## 2. MongoDB index initialization

Indexes and the specialist seed are created idempotently on orchestrator
startup. To run them explicitly (e.g. against an existing database):

```bash
# Inside the Compose stack:
docker compose --env-file .env -f infra/docker-compose.yml exec orchestrator \
  python -m app.db

# Or locally, with MongoDB/Redis from Compose and a local venv:
docker compose --env-file .env -f infra/docker-compose.yml up -d mongodb redis
python3 -m venv .venv && .venv/bin/pip install -e "services/orchestrator[dev]"
PYTHONPATH=.:services/orchestrator .venv/bin/python -m app.db
# or: make db-init
```

Safe to run repeatedly: compound indexes on `runs`, `tool_invocations`,
`token_spend`, `approval_decisions` (unique `decisionId` and `runId`)
plus the 8-specialist seed are all idempotent.

## 3. Local development without Docker for the apps

```bash
docker compose --env-file .env.example -f infra/docker-compose.yml up -d mongodb redis
npm install
PYTHONPATH=. LLM_MODE=replay .venv/bin/python -m uvicorn app.main:app \
  --app-dir services/orchestrator --reload --host 127.0.0.1 --port 8000
npm run dev:web   # Next.js on http://127.0.0.1:3000
```

## 4. Linting and typechecking

```bash
npm run lint        # ESLint + Next core-web-vitals (apps/web)
npm run typecheck   # packages/contracts + apps/web
# or: make lint && make typecheck
```

## 5. Test execution

```bash
# Contract parity + Python contract tests
python3 scripts/check_contract_parity.py
python3 -m unittest discover -s packages/contracts -p 'test_*.py' -v

# Backend pytest suite (LLM_MODE=replay): contract parity, MongoDB index
# idempotency, SSE streaming, secret redaction, RBAC, tampered-diff
cd services/orchestrator
LLM_MODE=replay PYTHONPATH=../..:. ../../.venv/bin/python -m pytest -q
cd ../..

# Frontend contract/component tests (Vitest + Testing Library)
npm run test

# Everything, via Make:
make test
```

## 6. Production build check

```bash
npm run build
docker build -f apps/web/Dockerfile -t signet/web:latest .
docker build -f services/orchestrator/Dockerfile -t signet/orchestrator:latest .
docker compose --env-file .env.example -f infra/docker-compose.yml config --quiet
```

## 7. Kubernetes baseline

```bash
kubectl apply -k infra/k8s
kubectl -n signet get pods,svc
kubectl -n signet port-forward svc/web 3000:3000
kubectl -n signet port-forward svc/orchestrator 8000:8000
```

Create real secrets out-of-band before any shared deployment (see the
comment in `infra/k8s/config.yaml`); live mode refuses dev secrets.

## 8. Terraform skeleton

```bash
cd infra/terraform
export TF_VAR_approval_signing_secret="$(openssl rand -hex 32)"
export TF_VAR_auth_jwt_secret="$(openssl rand -hex 32)"
terraform init
terraform validate
terraform plan
terraform apply
```

## 9. CI

`.github/workflows/ci.yml` runs on push to `main` and on pull requests:
frontend lint/typecheck/tests/build, backend contract parity + pytest
(replay), SonarQube analysis (when `SONAR_TOKEN` and `SONAR_HOST_URL`
secrets are configured; skipped with a notice otherwise), and both
container image builds plus Compose config validation.

## 10. Approval-gate smoke check

With the stack up and `AUTH_ALLOW_DEV_TOKENS=true` (local demo only):

```bash
BASE=http://127.0.0.1:8000
RUN_ID=$(curl -s -X POST $BASE/api/v1/runs -H 'Content-Type: application/json' \
  -d '{"prompt":"kubernetes pod crashloop, raise memory limits","domain":"container_orchestration","wait":true}' \
  | jq -r .runId)
curl -s $BASE/api/v1/runs/$RUN_ID/approval | jq '{status, signatureValid}'
OPERATOR=$(curl -s -X POST $BASE/api/v1/auth/dev-token \
  -H 'Content-Type: application/json' \
  -d '{"actor":"darsh","role":"operator"}' | jq -r .token)
curl -s -X POST $BASE/api/v1/runs/$RUN_ID/approve \
  -H "Authorization: Bearer $OPERATOR" -H 'Content-Type: application/json' \
  -d '{"note":"diff reviewed"}' | jq '{runId, status, decision}'
```
