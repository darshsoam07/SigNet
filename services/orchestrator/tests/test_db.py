"""Index/seed initialization tests against recording fakes.

Live MongoDB/Redis verification happens on the operator's machine via
``make db-init``; here the exact index plan and seed upserts are pinned.
"""

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import Settings  # noqa: E402
from app.db import Database, init_indexes_and_seed  # noqa: E402


class FakeCollection:
    def __init__(self) -> None:
        self.index_models: list = []
        self.seed_updates: list = []

    async def create_indexes(self, indexes):
        self.index_models = indexes
        return [index.document["name"] for index in indexes]

    async def update_one(self, filter_doc, update_doc, upsert=False):
        self.seed_updates.append((filter_doc, update_doc, upsert))
        return SimpleNamespace(upserted_id="seeded", matched_count=0)


class FakeMongoDb:
    def __init__(self) -> None:
        self.collections: dict[str, FakeCollection] = {}

    def __getitem__(self, name: str) -> FakeCollection:
        return self.collections.setdefault(name, FakeCollection())

    @property
    def specialist_agents(self) -> FakeCollection:
        return self["specialist_agents"]


def make_database() -> tuple[Database, FakeMongoDb]:
    database = Database.__new__(Database)
    fake_db = FakeMongoDb()
    database._settings = Settings()
    database.db = fake_db
    return database, fake_db


class TestInitIndexesAndSeed(unittest.IsolatedAsyncioTestCase):
    async def test_compound_indexes_on_all_four_collections(self) -> None:
        database, fake_db = make_database()
        created = await init_indexes_and_seed(database)
        self.assertEqual(
            set(created),
            {
                "runs",
                "tool_invocations",
                "token_spend",
                "approval_decisions",
                "specialist_agents",
            },
        )
        for name in (
            "runs",
            "tool_invocations",
            "token_spend",
            "approval_decisions",
        ):
            models = fake_db.collections[name].index_models
            compound = [
                model
                for model in models
                if len(model.document["key"]) > 1
            ]
            self.assertGreaterEqual(
                len(compound), 2, f"{name} needs compound indexes"
            )
            unique = [
                model for model in models if model.document.get("unique")
            ]
            expected_unique = 2 if name == "approval_decisions" else 1
            self.assertEqual(
                len(unique), expected_unique,
                f"{name} unique index count",
            )

    async def test_seed_upserts_eight_specialists_idempotently(self) -> None:
        database, fake_db = make_database()
        await init_indexes_and_seed(database)
        operations = fake_db.specialist_agents.seed_updates
        self.assertEqual(len(operations), 8)
        domains = {filter_doc["domain"] for filter_doc, _, _ in operations}
        self.assertEqual(
            domains,
            {
                "ci_cd",
                "cloud_infra",
                "code_analysis",
                "security_scanning",
                "container_orchestration",
                "performance_monitoring",
                "load_testing",
                "incident_response",
            },
        )
        for _, update_doc, upsert in operations:
            self.assertTrue(upsert)
            self.assertTrue(update_doc["$set"]["readOnly"])
            self.assertIn("$setOnInsert", update_doc)

    async def test_second_run_is_a_no_op_shape(self) -> None:
        database, _ = make_database()
        first = await init_indexes_and_seed(database)
        second = await init_indexes_and_seed(database)
        self.assertEqual(first, second)


if __name__ == "__main__":
    unittest.main()
