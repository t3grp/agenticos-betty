"""The job market service: source state, run queueing and execution outcomes."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.core.config import settings
from app.core.exceptions import BadRequestError, ConfigurationError, ConflictError, NotFoundError
from app.db.models.job_market import JobMarketRunStatus
from app.services.job_market import JobMarketService, cloakbrowser
from app.services.job_market import service as job_market_service
from app.services.job_market.parser import CollectedPosting
from app.services.job_market.sources import SOURCES
from app.worker import jobs
from app.worker.tasks import job_market_tasks

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).parent / "fixtures" / "job_market"
RUN_ID = uuid4()
USER_ID = uuid4()


class FakeRepo:
    """Stands in for the repository module, recording every call."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.active: dict[str, Any] = {}
        self.run: Any = None
        self.create_result: Any = None
        self.postings_result: list[Any] = []
        self.runs_result: list[Any] = []
        self.upsert_result = 0
        for name in (
            "create_run",
            "get_run",
            "update_run",
            "list_runs",
            "active_run_for_source",
            "upsert_postings",
            "list_postings",
        ):
            monkeypatch.setattr(job_market_service.job_market_repo, name, self._record(name))

    def _record(self, name: str) -> Any:
        async def call(*args: Any, **kwargs: Any) -> Any:
            self.calls.append((name, kwargs))
            if name == "active_run_for_source":
                return self.active.get(kwargs["source"])
            if name == "create_run":
                return self.create_result
            if name == "get_run":
                return self.run  # called positionally as get_run(db, run_id)
            if name == "update_run":
                values = kwargs["values"]
                for key, value in values.items():
                    setattr(kwargs["run"], key, value)
                return kwargs["run"]
            if name == "list_runs":
                return list(self.runs_result), len(self.runs_result)
            if name == "list_postings":
                return list(self.postings_result), len(self.postings_result)
            if name == "upsert_postings":
                return self.upsert_result
            raise AssertionError(f"unexpected repo call {name}")

        return call

    def calls_to(self, name: str) -> list[dict[str, Any]]:
        return [kwargs for called, kwargs in self.calls if called == name]


@pytest.fixture
def repo(monkeypatch: pytest.MonkeyPatch) -> FakeRepo:
    return FakeRepo(monkeypatch)


@pytest.fixture
def enqueued(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    mock = AsyncMock(return_value=uuid4())
    monkeypatch.setattr(job_market_service, "enqueue", mock)
    return mock


@pytest.fixture(autouse=True)
def _job_market_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", True)
    monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", "http://cloakbrowser:9222")
    monkeypatch.setattr(settings, "JOB_MARKET_GLASSDOOR_URL", "https://glassdoor.test/sg")
    monkeypatch.setattr(settings, "JOB_MARKET_LINKEDIN_URL", "https://linkedin.test/sg")
    monkeypatch.setattr(settings, "JOB_MARKET_MAX_POSTINGS", 100)


def _run(**overrides: Any) -> SimpleNamespace:
    values: dict[str, Any] = {
        "id": RUN_ID,
        "source": "glassdoor",
        "status": JobMarketRunStatus.QUEUED.value,
        "requested_by_user_id": None,
        "started_at": None,
        "finished_at": None,
        "pages_fetched": 0,
        "postings_found": 0,
        "postings_saved": 0,
        "error": None,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class FakeFetcher:
    def __init__(self, result: Any) -> None:
        self.result = result
        self.urls: list[str] = []

    async def fetch(self, url: str) -> str:
        self.urls.append(url)
        if isinstance(self.result, Exception):
            raise self.result
        return str(self.result)


class TestSources:
    async def test_state_reports_switch_endpoint_and_in_flight_run(self, repo: FakeRepo):
        active = SimpleNamespace(id=uuid4())
        repo.active = {"glassdoor": active}
        states = await JobMarketService(SimpleNamespace()).sources()
        assert [state.definition.key for state in states] == ["glassdoor", "linkedin"]
        assert [state.definition.label for state in states] == ["Glassdoor", "LinkedIn"]
        assert states[0].enabled is True
        assert states[0].configured is True
        assert states[0].active_run_id == active.id
        assert states[1].active_run_id is None

    async def test_disabled_and_unconfigured_states(self, repo: FakeRepo, monkeypatch):
        monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", False)
        monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", "")
        states = await JobMarketService(SimpleNamespace()).sources()
        assert all(not state.enabled and not state.configured for state in states)


class TestListing:
    async def test_postings_forward_filters_and_normalise_source(self, repo: FakeRepo):
        service = JobMarketService(SimpleNamespace())
        postings = await service.list_postings(
            source=" GlassDoor ", company="acme", limit=10, offset=5
        )
        assert postings == ([], 0)
        assert repo.calls_to("list_postings") == [
            {"source": "glassdoor", "company": "acme", "limit": 10, "offset": 5}
        ]

    async def test_postings_without_source_filter(self, repo: FakeRepo):
        rows = [SimpleNamespace(id=uuid4())]
        repo.postings_result = rows
        items, total = await JobMarketService(SimpleNamespace()).list_postings()
        assert items == rows and total == 1
        assert repo.calls_to("list_postings")[0]["source"] is None

    async def test_runs_forward_source_and_limit(self, repo: FakeRepo):
        runs = [SimpleNamespace(id=uuid4())]
        repo.runs_result = runs
        items, total = await JobMarketService(SimpleNamespace()).list_runs(
            source="linkedin", limit=7
        )
        assert items == runs and total == 1
        assert repo.calls_to("list_runs") == [{"source": "linkedin", "limit": 7}]

    async def test_runs_without_filter(self, repo: FakeRepo):
        await JobMarketService(SimpleNamespace()).list_runs()
        assert repo.calls_to("list_runs") == [{"source": None, "limit": 50}]

    @pytest.mark.parametrize("call", ["postings", "runs"])
    async def test_unknown_source_filter_is_a_bad_request(self, repo: FakeRepo, call: str):
        service = JobMarketService(SimpleNamespace())
        with pytest.raises(BadRequestError) as caught:
            if call == "postings":
                await service.list_postings(source="indeed")
            else:
                await service.list_runs(source="indeed")
        assert caught.value.code == "JOB_MARKET_UNKNOWN_SOURCE"
        assert "glassdoor, linkedin" in str(caught.value)
        assert repo.calls == []

    async def test_get_run_returns_the_row_or_not_found(self, repo: FakeRepo):
        run = _run()
        repo.run = run
        service = JobMarketService(SimpleNamespace())
        assert await service.get_run(RUN_ID) is run
        repo.run = None
        with pytest.raises(NotFoundError):
            await service.get_run(RUN_ID)


class TestQueueing:
    async def test_request_run_creates_a_run_and_enqueues_its_job(self, repo: FakeRepo, enqueued):
        created = _run(requested_by_user_id=USER_ID)
        repo.create_result = created
        run = await JobMarketService(SimpleNamespace()).request_run(
            source=" Glassdoor ", requested_by_user_id=USER_ID
        )
        assert run is created
        assert repo.calls_to("create_run") == [
            {"source": "glassdoor", "requested_by_user_id": USER_ID}
        ]
        enqueued.assert_awaited_once()
        args = enqueued.await_args
        assert args.args[1] is jobs.RUN_JOB_MARKET
        assert args.args[2] == jobs.JobMarketRun(run_id=created.id)
        assert args.kwargs == {"priority": jobs.Priority.SCHEDULED}

    async def test_unknown_source_is_rejected_before_configuration(
        self, repo: FakeRepo, monkeypatch
    ):
        monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", False)
        with pytest.raises(BadRequestError):
            await JobMarketService(SimpleNamespace()).request_run(
                source="indeed", requested_by_user_id=None
            )
        assert repo.calls == []

    async def test_disabled_feature_is_not_configured(self, repo: FakeRepo, monkeypatch, enqueued):
        monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", False)
        with pytest.raises(ConfigurationError, match="JOB_MARKET_ENABLED"):
            await JobMarketService(SimpleNamespace()).request_run(
                source="glassdoor", requested_by_user_id=None
            )
        assert repo.calls == []
        enqueued.assert_not_awaited()

    async def test_missing_sidecar_endpoint_is_not_configured(self, repo: FakeRepo, monkeypatch):
        monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", "")
        with pytest.raises(ConfigurationError, match="JOB_MARKET_CLOAKBROWSER_CDP_URL"):
            await JobMarketService(SimpleNamespace()).request_run(
                source="glassdoor", requested_by_user_id=None
            )
        assert repo.calls == []

    async def test_a_source_already_in_flight_is_a_conflict(self, repo: FakeRepo, enqueued):
        active = SimpleNamespace(id=uuid4())
        repo.active = {"glassdoor": active}
        with pytest.raises(ConflictError) as caught:
            await JobMarketService(SimpleNamespace()).request_run(
                source="glassdoor", requested_by_user_id=USER_ID
            )
        assert caught.value.code == "JOB_MARKET_RUN_IN_FLIGHT"
        assert caught.value.details == {"run_id": str(active.id), "source": "glassdoor"}
        assert repo.calls_to("create_run") == []
        enqueued.assert_not_awaited()

    async def test_collect_all_skips_when_disabled_or_unconfigured(
        self, repo: FakeRepo, monkeypatch
    ):
        service = JobMarketService(SimpleNamespace())
        monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", False)
        assert await service.collect_all() == 0
        monkeypatch.setattr(settings, "JOB_MARKET_ENABLED", True)
        monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", None)
        assert await service.collect_all() == 0
        assert repo.calls == []

    async def test_collect_all_queues_only_idle_sources(
        self, repo: FakeRepo, monkeypatch, enqueued
    ):
        idle = _run(id=uuid4())
        created: list[Any] = []

        async def create_run(*args: Any, **kwargs: Any) -> Any:
            created.append(kwargs["source"])
            return idle

        monkeypatch.setattr(job_market_service.job_market_repo, "create_run", create_run)
        repo.active = {"linkedin": SimpleNamespace(id=uuid4())}
        assert await JobMarketService(SimpleNamespace()).collect_all() == 1
        assert created == ["glassdoor"]
        enqueued.assert_awaited_once()
        assert enqueued.await_args.args[1] is jobs.RUN_JOB_MARKET
        assert enqueued.await_args.args[2] == jobs.JobMarketRun(run_id=idle.id)
        assert enqueued.await_args.kwargs == {"priority": jobs.Priority.SCHEDULED}

    async def test_collect_all_queues_every_idle_source(
        self, repo: FakeRepo, monkeypatch, enqueued
    ):
        runs = [_run(id=uuid4()), _run(id=uuid4(), source="linkedin")]
        remaining = list(runs)
        created: list[str] = []

        async def create_run(*args: Any, **kwargs: Any) -> Any:
            created.append(kwargs["source"])
            return remaining.pop(0)

        monkeypatch.setattr(job_market_service.job_market_repo, "create_run", create_run)
        assert await JobMarketService(SimpleNamespace()).collect_all() == 2
        assert created == ["glassdoor", "linkedin"]
        assert [call.args[2].run_id for call in enqueued.await_args_list] == [
            run.id for run in runs
        ]
        for call in enqueued.await_args_list:
            assert call.args[1] is jobs.RUN_JOB_MARKET
            assert call.kwargs == {"priority": jobs.Priority.SCHEDULED}


class TestExecuteRun:
    async def test_a_missing_run_does_nothing(self, repo: FakeRepo):
        repo.run = None
        assert await JobMarketService(SimpleNamespace()).execute_run(RUN_ID) == 0
        assert [name for name, _ in repo.calls] == ["get_run"]

    async def test_a_succeeded_run_is_not_run_again(self, repo: FakeRepo):
        run = _run(status=JobMarketRunStatus.SUCCEEDED.value, postings_saved=12)
        repo.run = run
        fetcher = FakeFetcher("<html></html>")
        assert await JobMarketService(SimpleNamespace(), fetcher=fetcher).execute_run(RUN_ID) == 12
        assert fetcher.urls == []
        assert repo.calls_to("update_run") == []

    async def test_success_saves_parsed_postings_and_records_counts(self, repo: FakeRepo):
        run = _run()
        repo.run = run
        html = (FIXTURES / "glassdoor_sg.html").read_text(encoding="utf-8")
        fetcher = FakeFetcher(html)
        saved = await JobMarketService(SimpleNamespace(), fetcher=fetcher).execute_run(RUN_ID)
        assert saved == 4
        assert fetcher.urls == ["https://glassdoor.test/sg"]
        updates = repo.calls_to("update_run")
        assert updates[0]["values"]["status"] == JobMarketRunStatus.RUNNING.value
        assert updates[0]["values"]["started_at"] is not None
        assert updates[0]["values"]["error"] is None
        assert updates[1]["values"]["status"] == JobMarketRunStatus.SUCCEEDED.value
        assert updates[1]["values"]["pages_fetched"] == 1
        assert updates[1]["values"]["postings_found"] == 4
        assert updates[1]["values"]["postings_saved"] == 4
        assert updates[1]["values"]["finished_at"] is not None
        assert run.status == JobMarketRunStatus.SUCCEEDED.value
        assert run.postings_saved == 4
        rows = repo.calls_to("upsert_postings")[0]["rows"]
        assert len(rows) == 4
        first = rows[0]
        observed_at = repo.calls_to("upsert_postings")[0]["observed_at"]
        assert first["source"] == "glassdoor"
        assert first["source_job_id"] == "1010114198226"
        assert first["title"] == "R&D Process Engineer (Thin Film)"
        assert first["company"] == "Applied Materials"
        assert first["location"] == "Singapore"
        assert first["country_code"] == "SG"
        assert first["salary_min"] == Decimal("83000.00")
        assert first["salary_max"] == Decimal("100000.00")
        assert first["currency"] == "SGD"
        assert first["raw"] == {
            "salary_text": "$83K - $100K (Glassdoor Est.)",
            "age_text": "3d",
        }
        assert first["first_seen_at"] == observed_at
        assert first["last_seen_at"] == observed_at
        assert len(first["dedupe_key"]) == 64
        assert rows[2]["company"] == "Lonza"
        assert rows[3]["salary_min"] == Decimal("5000.00")

    async def test_max_postings_caps_what_is_saved(self, repo: FakeRepo, monkeypatch):
        monkeypatch.setattr(settings, "JOB_MARKET_MAX_POSTINGS", 2)
        repo.run = _run()
        html = (FIXTURES / "glassdoor_sg.html").read_text(encoding="utf-8")
        saved = await JobMarketService(SimpleNamespace(), fetcher=FakeFetcher(html)).execute_run(
            RUN_ID
        )
        assert saved == 2
        assert repo.calls_to("upsert_postings")[0]["rows"].__len__() == 2
        values = repo.calls_to("update_run")[1]["values"]
        assert (values["postings_found"], values["postings_saved"]) == (2, 2)

    async def test_an_empty_result_skips_the_upsert(self, repo: FakeRepo):
        repo.run = _run(source="linkedin")
        saved = await JobMarketService(
            SimpleNamespace(), fetcher=FakeFetcher("<html></html>")
        ).execute_run(RUN_ID)
        assert saved == 0
        assert repo.calls_to("upsert_postings") == []
        values = repo.calls_to("update_run")[1]["values"]
        assert values["status"] == JobMarketRunStatus.SUCCEEDED.value
        assert values["postings_found"] == 0
        assert values["postings_saved"] == 0

    async def test_fetch_failures_are_recorded_on_the_run(self, repo: FakeRepo):
        html = (FIXTURES / "linkedin_sg.html").read_text(encoding="utf-8")
        repo.run = _run(source="linkedin")
        fetcher = FakeFetcher(cloakbrowser.JobMarketFetchError("browser unreachable"))
        saved = await JobMarketService(SimpleNamespace(), fetcher=fetcher).execute_run(RUN_ID)
        assert saved == 0
        assert fetcher.urls == ["https://linkedin.test/sg"]
        values = repo.calls_to("update_run")[1]["values"]
        assert values["status"] == JobMarketRunStatus.FAILED.value
        assert "browser unreachable" in str(values["error"])
        assert values["finished_at"] is not None
        assert "pages_fetched" not in values
        assert repo.calls_to("upsert_postings") == []
        # The fixture exists to keep the LinkedIn path exercised on success too.
        assert len(parse_postings(html)) == 3

    async def test_unknown_stored_source_fails_the_run(self, repo: FakeRepo):
        repo.run = _run(source="indeed")
        saved = await JobMarketService(
            SimpleNamespace(), fetcher=FakeFetcher("<html></html>")
        ).execute_run(RUN_ID)
        assert saved == 0
        values = repo.calls_to("update_run")[1]["values"]
        assert values["status"] == JobMarketRunStatus.FAILED.value
        assert "indeed" in str(values["error"])

    async def test_long_errors_are_truncated(self, repo: FakeRepo):
        repo.run = _run()
        fetcher = FakeFetcher(RuntimeError("x" * 5000))
        assert await JobMarketService(SimpleNamespace(), fetcher=fetcher).execute_run(RUN_ID) == 0
        values = repo.calls_to("update_run")[1]["values"]
        assert len(str(values["error"])) == job_market_service.MAX_ERROR_LENGTH

    async def test_without_an_injected_fetcher_the_sidecar_settings_are_used(
        self, repo: FakeRepo, monkeypatch
    ):
        repo.run = _run(source="linkedin")
        created: list[Any] = []

        async def fetch(url: str) -> str:
            created.append(url)
            return (FIXTURES / "linkedin_sg.html").read_text(encoding="utf-8")

        fetcher = FakeFetcher("")
        fetcher.fetch = fetch  # type: ignore[method-assign]
        factory = SimpleNamespace(from_settings=lambda: fetcher)
        monkeypatch.setattr(job_market_service, "CloakBrowserFetcher", factory)
        saved = await JobMarketService(SimpleNamespace()).execute_run(RUN_ID)
        assert saved == 3
        assert created == ["https://linkedin.test/sg"]

    async def test_every_known_source_has_a_listing_url(self):
        for definition in SOURCES.values():
            assert definition.listing_url.startswith("https://")


def parse_postings(html: str) -> list[CollectedPosting]:
    from app.services.job_market.parser import parse_listing_page

    return parse_listing_page(
        "linkedin", html, page_url="https://linkedin.test/sg", observed_at=datetime.now(UTC)
    )


class TestWorkerTasks:
    async def test_run_task_opens_its_own_session_and_executes(self, monkeypatch):
        service = SimpleNamespace(execute_run=AsyncMock(return_value=3))
        seen: list[Any] = []
        monkeypatch.setattr(
            job_market_tasks,
            "get_db_context",
            lambda: _context(seen.append, "db"),
        )
        monkeypatch.setattr(job_market_tasks, "JobMarketService", lambda db: service)
        assert await job_market_tasks.run_job_market(jobs.JobMarketRun(run_id=RUN_ID)) == 3
        service.execute_run.assert_awaited_once_with(RUN_ID)
        assert seen == ["db"]

    async def test_collect_task_opens_its_own_session_and_collects(self, monkeypatch):
        service = SimpleNamespace(collect_all=AsyncMock(return_value=2))
        seen: list[Any] = []
        monkeypatch.setattr(
            job_market_tasks,
            "get_db_context",
            lambda: _context(seen.append, "db"),
        )
        monkeypatch.setattr(job_market_tasks, "JobMarketService", lambda db: service)
        tick = jobs.Tick(scheduled_for=datetime.now(UTC))
        assert await job_market_tasks.collect_job_market(tick) == 2
        service.collect_all.assert_awaited_once_with()
        assert seen == ["db"]


@asynccontextmanager
async def _context(record: Any, value: Any):
    record(value)
    yield value
