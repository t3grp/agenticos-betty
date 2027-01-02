"""The job market repository: the statements it builds and the rows it writes."""

from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from sqlalchemy.dialects import postgresql

from app.db.models.job_market import JobMarketPosting, JobMarketRun, JobMarketRunStatus
from app.repositories import job_market as repo

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)


class _Session:
    def __init__(self, *results: object) -> None:
        self._results = list(results)
        self.statements: list[object] = []
        self.added: list[object] = []
        self.flushed = 0
        self.refreshed: list[object] = []

    async def execute(self, statement: object) -> object:
        self.statements.append(statement)
        return self._results.pop(0)

    def add(self, instance: object) -> None:
        self.added.append(instance)

    async def flush(self) -> None:
        self.flushed += 1

    async def refresh(self, instance: object) -> None:
        self.refreshed.append(instance)


def _scalar(value: object) -> MagicMock:
    return MagicMock(scalar_one_or_none=MagicMock(return_value=value))


def _count(value: int) -> MagicMock:
    return MagicMock(scalar_one=MagicMock(return_value=value))


def _scalars(values: list[object]) -> MagicMock:
    return MagicMock(scalars=MagicMock(return_value=MagicMock(all=MagicMock(return_value=values))))


def _compiled(statement: object) -> tuple[str, dict[str, object]]:
    compiled = statement.compile(dialect=postgresql.dialect())
    return str(compiled), dict(compiled.params)


class TestRuns:
    async def test_create_run_inserts_a_queued_row(self):
        db = _Session()
        user_id = uuid4()
        run = await repo.create_run(db, source="glassdoor", requested_by_user_id=user_id)
        assert isinstance(run, JobMarketRun)
        assert run.source == "glassdoor"
        assert run.status == JobMarketRunStatus.QUEUED.value
        assert run.requested_by_user_id == user_id
        assert db.added == [run]
        assert db.flushed == 1
        assert db.refreshed == [run]

    async def test_get_run_reads_by_id(self):
        run = SimpleNamespace(id=uuid4())
        db = _Session(_scalar(run))
        assert await repo.get_run(db, run.id) is run
        sql, params = _compiled(db.statements[0])
        assert "job_market_runs.id" in sql
        assert run.id in params.values()

    async def test_get_run_returns_none_when_absent(self):
        db = _Session(_scalar(None))
        assert await repo.get_run(db, uuid4()) is None

    async def test_update_run_assigns_each_field_and_refreshes(self):
        run = SimpleNamespace(id=uuid4(), status="queued", error=None)
        db = _Session()
        returned = await repo.update_run(db, run=run, values={"status": "running", "error": "x"})
        assert returned is run
        assert run.status == "running"
        assert run.error == "x"
        assert db.flushed == 1
        assert db.refreshed == [run]

    async def test_list_runs_without_a_source_filter(self):
        rows = [SimpleNamespace(id=uuid4())]
        db = _Session(_scalars(rows), _count(1))
        items, total = await repo.list_runs(db, limit=5)
        assert items == rows and total == 1
        sql, params = _compiled(db.statements[0])
        assert "job_market_runs.source =" not in sql
        assert "ORDER BY job_market_runs.created_at DESC" in sql
        assert "LIMIT" in sql
        assert 5 in params.values()
        count_sql, _ = _compiled(db.statements[1])
        assert count_sql.startswith("SELECT count(*)")

    async def test_list_runs_filters_by_source(self):
        db = _Session(_scalars([]), _count(0))
        items, total = await repo.list_runs(db, source="linkedin", limit=10)
        assert items == [] and total == 0
        for statement in db.statements:
            sql, params = _compiled(statement)
            assert "job_market_runs.source =" in sql
            assert "linkedin" in params.values()

    async def test_active_run_looks_for_queued_or_running_rows(self):
        run = SimpleNamespace(id=uuid4())
        db = _Session(_scalar(run))
        assert await repo.active_run_for_source(db, source="glassdoor") is run
        sql, params = _compiled(db.statements[0])
        assert "job_market_runs.source =" in sql
        assert "job_market_runs.status IN" in sql
        assert "ORDER BY job_market_runs.created_at DESC" in sql
        assert "LIMIT" in sql
        assert "glassdoor" in params.values()
        assert params["status_1"] == ["queued", "running"]

    async def test_latest_run_looks_at_every_status(self):
        db = _Session(_scalar(None))
        assert await repo.latest_run_for_source(db, source="glassdoor") is None
        sql, params = _compiled(db.statements[0])
        assert "status" not in sql.split("WHERE", 1)[1]
        assert "glassdoor" in params.values()


def _posting_row(**overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "dedupe_key": "a" * 64,
        "source": "glassdoor",
        "source_job_id": "123",
        "url": "https://www.glassdoor.sg/job-listing/x.htm?jl=123",
        "title": "Data Analyst",
        "company": "Acme",
        "location": "Singapore",
        "country_code": "SG",
        "salary_min": Decimal("5000.00"),
        "salary_max": Decimal("7000.00"),
        "currency": "SGD",
        "employment_type": None,
        "posted_at": NOW,
        "description": None,
        "raw": {"age_text": "3d"},
    }
    row.update(overrides)
    return row


class TestPostings:
    async def test_empty_rows_skip_the_database(self):
        db = _Session()
        assert await repo.upsert_postings(db, rows=[], observed_at=NOW) == 0
        assert db.statements == []
        assert db.flushed == 0

    async def test_upsert_keeps_first_seen_and_refreshes_the_rest(self):
        db = _Session(MagicMock())
        stale = datetime(2020, 1, 1, tzinfo=UTC)
        row = _posting_row(first_seen_at=stale, last_seen_at=stale, updated_at=stale)
        written = await repo.upsert_postings(db, rows=[row], observed_at=NOW)
        assert written == 1
        assert db.flushed == 1
        sql, _ = _compiled(db.statements[0])
        assert "INSERT INTO job_market_postings" in sql
        assert "ON CONFLICT (dedupe_key) DO UPDATE SET" in sql
        assert "first_seen_at" not in sql.split("DO UPDATE SET", 1)[1]
        for column in (
            "source_job_id = excluded.source_job_id",
            "url = excluded.url",
            "title = excluded.title",
            "company = excluded.company",
            "location = excluded.location",
            "salary_min = excluded.salary_min",
            "salary_max = excluded.salary_max",
            "currency = excluded.currency",
            "employment_type = excluded.employment_type",
            "posted_at = excluded.posted_at",
            "description = excluded.description",
            "raw = excluded.raw",
            "last_seen_at = excluded.last_seen_at",
            "updated_at = excluded.updated_at",
        ):
            assert column in sql
        values = db.statements[0].compile(dialect=postgresql.dialect()).params
        assert NOW in values.values()
        assert row["first_seen_at"] == stale  # the caller's dict is not mutated

    async def test_upsert_accepts_several_rows(self):
        db = _Session(MagicMock())
        rows = [_posting_row(), _posting_row(dedupe_key="b" * 64, source="linkedin")]
        assert await repo.upsert_postings(db, rows=rows, observed_at=NOW) == 2

    async def test_list_postings_without_filters(self):
        rows = [SimpleNamespace(id=uuid4())]
        db = _Session(_scalars(rows), _count(1))
        items, total = await repo.list_postings(db)
        assert items == rows and total == 1
        sql, _ = _compiled(db.statements[0])
        assert "job_market_postings.source =" not in sql
        assert "ILIKE" not in sql
        assert "ORDER BY job_market_postings.last_seen_at DESC" in sql
        assert "LIMIT" in sql and "OFFSET" in sql

    async def test_list_postings_filters_by_source_and_company(self):
        db = _Session(_scalars([]), _count(0))
        items, total = await repo.list_postings(
            db, source="linkedin", company="acme", limit=10, offset=20
        )
        assert items == [] and total == 0
        for statement in db.statements:
            sql, params = _compiled(statement)
            assert "job_market_postings.source =" in sql
            assert "ILIKE" in sql
            assert "linkedin" in params.values()
            assert "%acme%" in params.values()
        list_sql, list_params = _compiled(db.statements[0])
        assert "LIMIT" in list_sql and "OFFSET" in list_sql
        assert 10 in list_params.values() and 20 in list_params.values()

    async def test_postings_model_table_is_the_one_queried(self):
        assert JobMarketPosting.__tablename__ == "job_market_postings"
