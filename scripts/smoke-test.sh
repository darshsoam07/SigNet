#!/usr/bin/env bash
# One-command end-to-end smoke test against the live stack.
#
#   make up            # or: LLM_MODE=replay docker compose -f infra/docker-compose.yml up -d --build
#   ./scripts/smoke-test.sh
#
# Defaults match this repo's actual API (FastAPI /api/v1/runs, HS256 JWT
# Bearer auth, dev-token minting for local demos). Every path/header is
# overridable via environment variables without editing the body:
#
#   AUTH_HEADER="Authorization" VIEWER_TOKEN="Bearer <jwt>" \
#   OPERATOR_TOKEN="Bearer <jwt>" ./scripts/smoke-test.sh
set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:8000}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3000}"
AUTH_HEADER="${AUTH_HEADER:-Authorization}"
# Empty = mint local dev JWTs via /api/v1/auth/dev-token
# (requires AUTH_ALLOW_DEV_TOKENS=true, local/non-production only).
VIEWER_TOKEN="${VIEWER_TOKEN:-}"
OPERATOR_TOKEN="${OPERATOR_TOKEN:-}"
RUNS_PATH="${RUNS_PATH:-/api/v1/runs}"
APPROVE_SUFFIX="${APPROVE_SUFFIX:-/approve}"
REJECT_SUFFIX="${REJECT_SUFFIX:-/reject}"
DEV_TOKEN_PATH="${DEV_TOKEN_PATH:-/api/v1/auth/dev-token}"
TIMEOUT_SECS="${TIMEOUT_SECS:-60}"

DOMAINS=(
  ci_cd
  cloud_infra
  code_analysis
  security_scanning
  container_orchestration
  performance_monitoring
  load_testing
  incident_response
)

for bin in curl jq; do
  command -v "$bin" >/dev/null 2>&1 || {
    echo "FAIL: missing required CLI tool: $bin" >&2
    exit 1
  }
done

pass() { printf "\033[32mPASS\033[0m  %s\n" "$1"; }
fail() { printf "\033[31mFAIL\033[0m  %s\n" "$1" >&2; exit 1; }

RESPONSE_BODY=""
RESPONSE_CODE=""
request_json() {
  local method="$1" url="$2" token="${3:-}" body="${4:-}"
  local out
  local args=(-sS -X "$method" "$url" -H "Content-Type: application/json" -w "\n%{http_code}")
  [[ -n "$token" ]] && args+=(-H "${AUTH_HEADER}: ${token}")
  [[ -n "$body" ]] && args+=(-d "$body")
  out="$(curl "${args[@]}")"
  RESPONSE_CODE="$(echo "$out" | tail -n1)"
  RESPONSE_BODY="$(echo "$out" | sed '$d')"
}

mint_token() {
  local actor="$1" role="$2" payload
  payload="$(jq -nc --arg a "$actor" --arg r "$role" '{actor: $a, role: $r}')"
  request_json POST "${API_URL}${DEV_TOKEN_PATH}" "" "$payload"
  [[ "$RESPONSE_CODE" == "200" ]] || fail "dev-token mint for ${role} failed (${RESPONSE_CODE}): ${RESPONSE_BODY}. Set AUTH_ALLOW_DEV_TOKENS=true or pass VIEWER_TOKEN/OPERATOR_TOKEN."
  echo "Bearer $(echo "$RESPONSE_BODY" | jq -r '.token')"
}

echo "==> 1. Service & dependency health"
deadline=$((SECONDS + TIMEOUT_SECS))
until curl -sf "${API_URL}/readyz" >/dev/null 2>&1; do
  ((SECONDS < deadline)) || fail "/readyz did not become ready within ${TIMEOUT_SECS}s"
  sleep 1
done
curl -sf "${API_URL}/healthz" >/dev/null || fail "/healthz failed"
readyz="$(curl -sf "${API_URL}/readyz")"
[[ "$(echo "$readyz" | jq -r '.checks.mongodb')" == "ok" ]] || fail "MongoDB not ok: ${readyz}"
[[ "$(echo "$readyz" | jq -r '.checks.redis')" == "ok" ]] || fail "Redis not ok: ${readyz}"
pass "FastAPI /healthz and /readyz (MongoDB + Redis) are healthy"

curl -sf "$WEB_URL" >/dev/null || fail "Next.js console unreachable at ${WEB_URL}"
pass "Next.js web console responds at ${WEB_URL}"

[[ -n "$VIEWER_TOKEN" ]] || VIEWER_TOKEN="$(mint_token vera viewer)"
[[ -n "$OPERATOR_TOKEN" ]] || OPERATOR_TOKEN="$(mint_token darsh operator)"

echo "==> 2. Replay runs across all 8 specialist domains"
for domain in "${DOMAINS[@]}"; do
  payload="$(jq -nc --arg d "$domain" '{
    domain: $d,
    prompt: ("Run read-only diagnostic check for " + $d),
    wait: true
  }')"
  request_json POST "${API_URL}${RUNS_PATH}" "$OPERATOR_TOKEN" "$payload"
  [[ "$RESPONSE_CODE" =~ ^20[012]$ ]] || fail "${domain} returned HTTP ${RESPONSE_CODE}: ${RESPONSE_BODY}"

  status="$(echo "$RESPONSE_BODY" | jq -r '.status // empty')"
  run_id="$(echo "$RESPONSE_BODY" | jq -r '.runId // .run_id // empty')"
  [[ -n "$run_id" ]] || fail "${domain} missing runId in response: ${RESPONSE_BODY}"
  # Replay fixtures propose actions, so runs halt at the approval gate.
  [[ "$status" =~ ^(awaiting_approval|done)$ ]] || fail "${domain} unexpected status '${status}'"
  pass "${domain} -> runId=${run_id} (status=${status})"
done

echo "==> 3. Mutating action gate, HMAC tampering & RBAC checks"
create_mutation_run() {
  local payload
  payload="$(jq -nc '{
    domain: "container_orchestration",
    prompt: "Scale payments deployment in production from 2 to 6 replicas",
    wait: true
  }')"
  request_json POST "${API_URL}${RUNS_PATH}" "$OPERATOR_TOKEN" "$payload"
  [[ "$RESPONSE_CODE" =~ ^20[012]$ ]] || fail "mutation trigger failed (${RESPONSE_CODE}): ${RESPONSE_BODY}"
  MUT_RUN_ID="$(echo "$RESPONSE_BODY" | jq -r '.runId // .run_id // empty')"
  MUT_STATUS="$(echo "$RESPONSE_BODY" | jq -r '.status // empty')"
  MUT_DIGEST="$(echo "$RESPONSE_BODY" | jq -r '.dryRun.digest // .signature // .digest // empty')"
  [[ "$MUT_STATUS" == "awaiting_approval" ]] || fail "expected awaiting_approval, got '${MUT_STATUS}'"
  [[ -n "$MUT_DIGEST" ]] || fail "missing signed dry-run digest: ${RESPONSE_BODY}"
}

create_mutation_run
pass "Mutating run ${MUT_RUN_ID} paused in awaiting_approval (digest ${MUT_DIGEST:0:16}…)"

# Signature verification view must report a valid HMAC.
request_json GET "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}/approval" "$OPERATOR_TOKEN"
[[ "$(echo "$RESPONSE_BODY" | jq -r '.signatureValid')" == "true" ]] \
  || fail "signatureValid is not true: ${RESPONSE_BODY}"
pass "Signed dry-run diff verifies (HMAC-SHA256)"

# 3a. Viewer must be blocked (403)
viewer_body="$(jq -nc --arg d "$MUT_DIGEST" '{note: "unauthorized attempt", expectedDigest: $d}')"
request_json POST "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}${APPROVE_SUFFIX}" "$VIEWER_TOKEN" "$viewer_body"
[[ "$RESPONSE_CODE" == "403" ]] || fail "expected 403 for viewer approval, got ${RESPONSE_CODE}: ${RESPONSE_BODY}"
pass "Viewer role rejected with HTTP 403"

# 3b. Tampered digest pin must be rejected (409): the diff the operator
# claims to have reviewed is not the signed diff on record.
tampered_body="$(jq -nc '{
  note: "tampered payload",
  expectedDigest: "0000000000000000000000000000000000000000000000000000000000000000"
}')"
request_json POST "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}${APPROVE_SUFFIX}" "$OPERATOR_TOKEN" "$tampered_body"
[[ "$RESPONSE_CODE" =~ ^(400|403|409|422)$ ]] || fail "tampered digest was not rejected (HTTP ${RESPONSE_CODE}): ${RESPONSE_BODY}"
pass "Tampered digest rejected with HTTP ${RESPONSE_CODE}"

# 3c. Valid operator approval succeeds, pinned to the reviewed digest
approve_body="$(jq -nc --arg d "$MUT_DIGEST" '{note: "smoke-test approved", expectedDigest: $d}')"
request_json POST "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}${APPROVE_SUFFIX}" "$OPERATOR_TOKEN" "$approve_body"
[[ "$RESPONSE_CODE" =~ ^20[0124]$ ]] || fail "valid operator approval failed (${RESPONSE_CODE}): ${RESPONSE_BODY}"
[[ "$(echo "$RESPONSE_BODY" | jq -r '.status')" == "done" ]] \
  || fail "approved run did not settle done: ${RESPONSE_BODY}"
pass "Operator approval accepted for ${MUT_RUN_ID}"

# 3d. Second decision on the same run conflicts (immutable record)
request_json POST "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}${REJECT_SUFFIX}" "$OPERATOR_TOKEN" "$approve_body"
[[ "$RESPONSE_CODE" == "409" ]] || fail "expected 409 for second decision, got ${RESPONSE_CODE}: ${RESPONSE_BODY}"
pass "Second decision rejected with HTTP 409 (immutable approval_decisions)"

# 3e. Fresh mutating run rejected cleanly
create_mutation_run
reject_body="$(jq -nc --arg d "$MUT_DIGEST" '{note: "smoke-test rejected", expectedDigest: $d}')"
request_json POST "${API_URL}${RUNS_PATH}/${MUT_RUN_ID}${REJECT_SUFFIX}" "$OPERATOR_TOKEN" "$reject_body"
[[ "$RESPONSE_CODE" =~ ^20[0124]$ ]] || fail "valid operator rejection failed (${RESPONSE_CODE}): ${RESPONSE_BODY}"
[[ "$(echo "$RESPONSE_BODY" | jq -r '.status')" == "failed" ]] \
  || fail "rejected run did not settle failed: ${RESPONSE_BODY}"
pass "Operator rejection recorded for ${MUT_RUN_ID}"

echo "All smoke checks passed."
