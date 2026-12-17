"""MongoDB (Motor) and Redis clients, run persistence, event publishing,
and idempotent index/seed initialization.

MongoDB is the record; Redis is the live channel. Every run event is
persisted inside the run document *and* published to Redis (pub/sub for
live SSE subscribers, a capped stream for catch-up), so a disconnected
client can always rebuild history from MongoDB alone (ADR 0001).

Initialize indexes and seed data from the repository root:

    PYTHONPATH=.:services/orchestrator python3 -m app.db

or simply ``make db-init``. Safe to run repeatedly.
"""

import argparse
import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator
from typing import Any

import redis.asyncio as redis
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING, IndexModel

from app.agents.specialists import SPECIALISTS
from app.config import Settings
from app.logging_config import configure_logging
from app.models import ApprovalDecision, RunEvent, RunRecord, utcnow
from packages.contracts.schemas import AgentDomain, RunStatus

logger = logging.getLogger(__name__)

COLLECTIONS = (
    "runs",
    "tool_invocations",
    "token_spend",
    "approval_decisions",
    "specialist_agents",
)


def run_channel(run_id: str) -> str:
    return f"runs:{run_id}:events"


def run_stream(run_id: str) -> str:
    return f"runs:{run_id}:stream"


class _RedisSubscription:
    """Active Redis pub/sub subscription with guaranteed cleanup."""

    def __init__(self, pubsub: Any, channel: str) -> None:
        self._pubsub = pubsub
        self._channel = channel
        self._listener = pubsub.listen()
        self._closed = False

    def __aiter__(self) -> "_RedisSubscription":
        return self

    async def __anext__(self) -> RunEvent:
        while True:
            message = await self._listener.__anext__()
            if message.get("type") != "message":
                continue
            data = message["data"]
            if isinstance(data, bytes):
                data = data.decode("utf-8")
            return RunEvent.model_validate(json.loads(data))

    async def aclose(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            await self._pubsub.unsubscribe(self._channel)
        finally:
            await self._pubsub.aclose()


class Database:
    """Owns the Motor and Redis clients and every query against them."""

    def __init__(
        self,
        settings: Settings,
        *,
        mongo_client: AsyncIOMotorClient | None = None,
        redis_client: Any | None = None,
    ) -> None:
        self._settings = settings
        self.mongo: AsyncIOMotorClient = mongo_client or AsyncIOMotorClient(
            settings.mongodb_uri, serverSelectionTimeoutMS=2000
        )
        self.db: AsyncIOMotorDatabase = self.mongo[settings.mongodb_db]
        self._owns_pubsub_redis = redis_client is None
        self.redis = redis_client or redis.from_url(
            settings.redis_url,
            socket_connect_timeout=2,
            socket_timeout=5,
            decode_responses=True,
        )
        # Dedicated client for long-lived SSE pub/sub: no read timeout,
        # TCP keepalive + health checks keep idle approval streams alive.
        self._pubsub_redis = (
            redis_client
            if redis_client is not None
            else redis.from_url(
                settings.redis_url,
                socket_connect_timeout=2,
                socket_timeout=None,
                socket_keepalive=True,
                health_check_interval=30,
                decode_responses=True,
            )
        )

    async def close(self) -> None:
        self.mongo.close()
        await self.redis.aclose()
        if self._owns_pubsub_redis:
            await self._pubsub_redis.aclose()

    async def ping_mongodb(self) -> bool:
        try:
            await self.mongo.admin.command("ping")
            return True
        except Exception:
            return False

    async def ping_redis(self) -> bool:
        try:
            return bool(await self.redis.ping())
        except Exception:
            return False

    # -- Run persistence (RunStore protocol) -------------------------------

    async def create_run(self, run: RunRecord) -> None:
        await self.db.runs.insert_one(run.to_document())

    async def update_run(self, run: RunRecord) -> None:
        await self.db.runs.update_one(
            {"runId": run.run_id},
            {"$set": run.to_document()},
            upsert=True,
        )

    async def get_run(self, run_id: str) -> RunRecord | None:
        document = await self.db.runs.find_one({"runId": run_id})
        return RunRecord.from_document(document) if document else None

    async def list_runs(
        self,
        *,
        domain: AgentDomain | None = None,
        status: RunStatus | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[RunRecord]:
        query: dict[str, Any] = {}
        if domain is not None:
            query["domain"] = domain.value
        if status is not None:
            query["status"] = status.value
        cursor = (
            self.db.runs.find(query)
            .sort("createdAt", DESCENDING)
            .skip(offset)
            .limit(limit)
        )
        return [RunRecord.from_document(doc) async for doc in cursor]

    async def record_token_spend(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        provider: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
    ) -> None:
        await self.db.token_spend.insert_one(
            {
                "spendId": f"spend_{uuid.uuid4().hex[:16]}",
                "runId": run_id,
                "domain": domain.value,
                "provider": provider,
                "model": model,
                "inputTokens": input_tokens,
                "outputTokens": output_tokens,
                "totalTokens": input_tokens + output_tokens,
                "createdAt": utcnow(),
            }
        )

    async def record_approval_decision(
        self, decision: ApprovalDecision
    ) -> None:
        """Insert-only. Unique decisionId and runId indexes make
        approval decisions immutable and one-per-run."""
        await self.db.approval_decisions.insert_one(decision.to_document())

    async def get_approval_decision(
        self, run_id: str
    ) -> ApprovalDecision | None:
        document = await self.db.approval_decisions.find_one({"runId": run_id})
        return (
            ApprovalDecision.from_document(document) if document else None
        )

    async def record_tool_invocation(
        self,
        *,
        run_id: str,
        domain: AgentDomain,
        tool_name: str,
        action_id: str,
        status: str,
    ) -> None:
        await self.db.tool_invocations.insert_one(
            {
                "invocationId": f"inv_{uuid.uuid4().hex[:16]}",
                "runId": run_id,
                "domain": domain.value,
                "toolName": tool_name,
                "actionId": action_id,
                "status": status,
                "createdAt": utcnow(),
            }
        )

    # -- Event publishing (EventPublisher protocol) ------------------------

    async def publish(self, event: RunEvent) -> None:
        payload = json.dumps(event.to_wire())
        await self.redis.publish(run_channel(event.run_id), payload)
        await self.redis.xadd(
            run_stream(event.run_id),
            {"seq": str(event.seq), "event": payload},
            maxlen=1000,
            approximate=True,
        )

    async def open_subscription(self, run_id: str) -> _RedisSubscription:
        channel = run_channel(run_id)
        pubsub = self._pubsub_redis.pubsub()
        await pubsub.subscribe(channel)
        return _RedisSubscription(pubsub, channel)

    async def subscribe(self, run_id: str) -> AsyncIterator[RunEvent]:
        subscription = await self.open_subscription(run_id)
        try:
            async for event in subscription:
                yield event
        finally:
            await subscription.aclose()


async def init_indexes_and_seed(database: Database) -> dict[str, list[str]]:
    """Create compound indexes and seed the specialist catalog.

    Idempotent: index creation is a no-op when the index already exists
    with the same definition, and seeding upserts by domain, so running
    this on every deploy is safe. Returns the index names per collection.
    """
    db = database.db
    index_plan: dict[str, list[IndexModel]] = {
        "runs": [
            IndexModel([("runId", ASCENDING)], unique=True, name="runId_unique"),
            IndexModel(
                [("status", ASCENDING), ("createdAt", DESCENDING)],
                name="status_createdAt",
            ),
            IndexModel(
                [("domain", ASCENDING), ("createdAt", DESCENDING)],
                name="domain_createdAt",
            ),
            IndexModel(
                [("requestedBy", ASCENDING), ("createdAt", DESCENDING)],
                name="requestedBy_createdAt",
            ),
        ],
        "tool_invocations": [
            IndexModel(
                [("invocationId", ASCENDING)],
                unique=True,
                name="invocationId_unique",
            ),
            IndexModel(
                [("runId", ASCENDING), ("createdAt", ASCENDING)],
                name="runId_createdAt",
            ),
            IndexModel(
                [
                    ("domain", ASCENDING),
                    ("toolName", ASCENDING),
                    ("createdAt", DESCENDING),
                ],
                name="domain_toolName_createdAt",
            ),
        ],
        "token_spend": [
            IndexModel(
                [("spendId", ASCENDING)], unique=True, name="spendId_unique"
            ),
            IndexModel(
                [("runId", ASCENDING), ("createdAt", ASCENDING)],
                name="runId_createdAt",
            ),
            IndexModel(
                [
                    ("provider", ASCENDING),
                    ("model", ASCENDING),
                    ("createdAt", DESCENDING),
                ],
                name="provider_model_createdAt",
            ),
            IndexModel(
                [("domain", ASCENDING), ("createdAt", DESCENDING)],
                name="domain_createdAt",
            ),
        ],
        "approval_decisions": [
            IndexModel(
                [("decisionId", ASCENDING)],
                unique=True,
                name="decisionId_unique",
            ),
            IndexModel(
                [("runId", ASCENDING)],
                unique=True,
                name="runId_unique",
            ),
            IndexModel(
                [("runId", ASCENDING), ("createdAt", ASCENDING)],
                name="runId_createdAt",
            ),
            IndexModel(
                [("decision", ASCENDING), ("createdAt", DESCENDING)],
                name="decision_createdAt",
            ),
            IndexModel(
                [("decidedBy", ASCENDING), ("createdAt", DESCENDING)],
                name="decidedBy_createdAt",
            ),
        ],
        "specialist_agents": [
            IndexModel(
                [("domain", ASCENDING)], unique=True, name="domain_unique"
            ),
        ],
    }

    created: dict[str, list[str]] = {}
    for collection_name, indexes in index_plan.items():
        created[collection_name] = await db[collection_name].create_indexes(
            indexes
        )

    upserted = matched = 0
    for specialist in SPECIALISTS.values():
        result = await db.specialist_agents.update_one(
            {"domain": specialist.domain.value},
            {
                "$set": {
                    **specialist.seed_document(),
                    "updatedAt": utcnow(),
                },
                "$setOnInsert": {"createdAt": utcnow()},
            },
            upsert=True,
        )
        upserted += 1 if result.upserted_id is not None else 0
        matched += result.matched_count
    logger.info(
        "indexes and seed ready",
        extra={
            "fields": {
                "collections": {
                    name: indexes for name, indexes in created.items()
                },
                "specialistsUpserted": upserted,
                "specialistsMatched": matched,
            }
        },
    )
    return created


async def _main() -> None:
    parser = argparse.ArgumentParser(
        description="Create MongoDB indexes and seed the specialist catalog."
    )
    parser.add_argument(
        "--app-dir",
        default="services/orchestrator",
        help="Accepted for symmetry with uvicorn; not used.",
    )
    parser.parse_args()
    settings = Settings.from_env()
    configure_logging(settings.log_level)
    database = Database(settings)
    try:
        if not await database.ping_mongodb():
            raise SystemExit(
                "MongoDB is unreachable; start it first "
                "(docker compose --env-file .env -f infra/docker-compose.yml "
                "up -d mongodb redis)"
            )
        created = await init_indexes_and_seed(database)
        for collection_name, indexes in created.items():
            print(f"{collection_name}: {', '.join(indexes)}")
        print(f"specialist_agents: seeded {len(SPECIALISTS)} specialists")
    finally:
        await database.close()


if __name__ == "__main__":
    asyncio.run(_main())
