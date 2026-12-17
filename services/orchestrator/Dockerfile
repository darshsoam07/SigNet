# syntax=docker/dockerfile:1
# Multi-stage, non-root. Build context is the repository root (see
# infra/docker-compose.yml), because the orchestrator imports
# packages/contracts/schemas.py.

FROM python:3.12-slim AS builder
ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /build
COPY services/orchestrator/pyproject.toml services/orchestrator/README.md ./services/orchestrator/
COPY services/orchestrator/app ./services/orchestrator/app
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install ./services/orchestrator

FROM python:3.12-slim AS runner
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/srv:/srv/services/orchestrator \
    PATH=/opt/venv/bin:$PATH \
    LLM_MODE=replay
WORKDIR /srv
RUN addgroup --system orchestrator \
    && adduser --system --ingroup orchestrator --home /srv orchestrator
COPY --from=builder /opt/venv /opt/venv
COPY --chown=orchestrator:orchestrator services/orchestrator/app ./services/orchestrator/app
COPY --chown=orchestrator:orchestrator packages/__init__.py ./packages/__init__.py
COPY --chown=orchestrator:orchestrator packages/contracts/__init__.py packages/contracts/schemas.py ./packages/contracts/
USER orchestrator
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
