"""OpenTelemetry setup.

A tracer provider is always installed so supervisor and LLM spans exist
in every mode. Export is opt-in: set ``OTEL_EXPORTER_OTLP_ENDPOINT`` to
ship spans over OTLP/HTTP; without it spans stay in-process and nothing
leaves the machine (consistent with replay-first, offline-by-default).
"""

import logging

from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from app.config import Settings

logger = logging.getLogger(__name__)

_configured = False


def setup_telemetry(app: FastAPI, settings: Settings) -> trace.Tracer:
    global _configured
    if not _configured:
        provider = TracerProvider(
            resource=Resource.create(
                {
                    "service.name": settings.otel_service_name,
                    "service.version": "0.2.0",
                    "llm.mode": settings.llm_mode.value,
                }
            )
        )
        if settings.otel_exporter_otlp_endpoint:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import (
                OTLPSpanExporter,
            )

            provider.add_span_processor(
                BatchSpanProcessor(
                    OTLPSpanExporter(
                        endpoint=settings.otel_exporter_otlp_endpoint
                    )
                )
            )
            logger.info(
                "OpenTelemetry OTLP export enabled",
                extra={"fields": {"endpoint": settings.otel_exporter_otlp_endpoint}},
            )
        trace.set_tracer_provider(provider)
        _configured = True

    if not getattr(app.state, "otel_instrumented", False):
        FastAPIInstrumentor.instrument_app(app)
        app.state.otel_instrumented = True
    return trace.get_tracer("signet-orchestrator")
