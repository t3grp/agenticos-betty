"""Collecting job postings from Glassdoor and LinkedIn, on demand or on a schedule."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import BadRequestError, ConfigurationError, ConflictError, NotFoundError
from app.db.models.job_market import JobMarketPosting, JobMarketRun, JobMarketRunStatus
from app.repositories import job_market as job_market_repo
from app.services.background_jobs import enqueue
from app.services.job_market.cloakbrowser import CloakBrowserFetcher, JobMarketFetcher
from app.services.job_market.parser import CollectedPosting, parse_listing_page
from app.services.job_market.sources import SOURCES, SourceDefinition
from app.worker import jobs

logger = logging.getLogger(__name__)

MAX_ERROR_LENGTH = 2_000


@dataclass(frozen=True)
class SourceState:
    """One board as the caller's console sees it: configured, enabled, and busy or not."""

    definition: SourceDefinition
    enabled: bool
    configured: bool
    active_run_id: UUID | None


def _posting_row(posting: CollectedPosting, *, observed_at: datetime) -> dict[str, Any]:
    return {
        "dedupe_key": posting.dedupe_key,
        "source": posting.source,
        "source_job_id": posting.source_job_id,
        "url": posting.url,
        "title": posting.title,
        "company": posting.company,
        "location": posting.location,
        "country_code": "SG",
        "salary_min": posting.salary_min,
        "salary_max": posting.salary_max,
        "currency": posting.currency,
        "employment_type": posting.employment_type,
        "posted_at": posting.posted_at,
        "description": posting.description,
        "raw": posting.raw,
        "first_seen_at": observed_at,
        "last_seen_at": observed_at,
    }


def _source_key(source: str) -> str:
    value = source.strip().lower()
    if value not in SOURCES:
        known = ", ".join(sorted(SOURCES))
        raise BadRequestError(
            f"Unknown job market source {source!r}; expected one of: {known}",
            code="JOB_MARKET_UNKNOWN_SOURCE",
            details={"source": source},
        )
    return value


class JobMarketService:
    """Coordinates collection runs and reads the postings they saved."""

    def __init__(self, db: AsyncSession, *, fetcher: JobMarketFetcher | None = None) -> None:
        self._db = db
        self._fetcher = fetcher

    async def sources(self) -> list[SourceState]:
        enabled = settings.JOB_MARKET_ENABLED
        configured = bool(settings.JOB_MARKET_CLOAKBROWSER_CDP_URL)
        states: list[SourceState] = []
        for definition in SOURCES.values():
            active = await job_market_repo.active_run_for_source(self._db, source=definition.key)
            states.append(
                SourceState(
                    definition=definition,
                    enabled=enabled,
                    configured=configured,
                    active_run_id=active.id if active is not None else None,
                )
            )
        return states

    async def list_postings(
        self,
        *,
        source: str | None = None,
        company: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[JobMarketPosting], int]:
        key = _source_key(source) if source else None
        return await job_market_repo.list_postings(
            self._db, source=key, company=company, limit=limit, offset=offset
        )

    async def list_runs(
        self, *, source: str | None = None, limit: int = 50
    ) -> tuple[list[JobMarketRun], int]:
        key = _source_key(source) if source else None
        return await job_market_repo.list_runs(self._db, source=key, limit=limit)

    async def get_run(self, run_id: UUID) -> JobMarketRun:
        run = await job_market_repo.get_run(self._db, run_id)
        if run is None:
            raise NotFoundError("Job market run not found", details={"run_id": str(run_id)})
        return run

    async def request_run(self, *, source: str, requested_by_user_id: UUID | None) -> JobMarketRun:
        """Queue one collection now, refusing while the source already has one in flight."""

        key = _source_key(source)
        self._require_configured()
        active = await job_market_repo.active_run_for_source(self._db, source=key)
        if active is not None:
            raise ConflictError(
                "A collection is already queued or running for this job board.",
                code="JOB_MARKET_RUN_IN_FLIGHT",
                details={"run_id": str(active.id), "source": key},
            )
        return await self._start_run(key, requested_by_user_id=requested_by_user_id)

    async def collect_all(self) -> int:
        """Queue every enabled board that has nothing in flight; the daily sweep's entry."""

        if not settings.JOB_MARKET_ENABLED or not settings.JOB_MARKET_CLOAKBROWSER_CDP_URL:
            return 0
        queued = 0
        for key in SOURCES:
            active = await job_market_repo.active_run_for_source(self._db, source=key)
            if active is not None:
                continue
            await self._start_run(key, requested_by_user_id=None)
            queued += 1
        return queued

    async def _start_run(self, source: str, *, requested_by_user_id: UUID | None) -> JobMarketRun:
        run = await job_market_repo.create_run(
            self._db, source=source, requested_by_user_id=requested_by_user_id
        )
        await enqueue(
            self._db,
            jobs.RUN_JOB_MARKET,
            jobs.JobMarketRun(run_id=run.id),
            priority=jobs.Priority.SCHEDULED,
        )
        return run

    def _require_configured(self) -> None:
        if not settings.JOB_MARKET_ENABLED:
            raise ConfigurationError(
                "Job market extraction is off. Set JOB_MARKET_ENABLED=true after "
                "reviewing the target boards' terms of service."
            )
        if not settings.JOB_MARKET_CLOAKBROWSER_CDP_URL:
            raise ConfigurationError(
                "Job market extraction needs JOB_MARKET_CLOAKBROWSER_CDP_URL pointing at "
                "the CloakBrowser CDP sidecar, for example http://cloakbrowser:9222."
            )

    async def execute_run(self, run_id: UUID) -> int:
        """Run a queued collection; failures are recorded on the run, never raised at the worker."""

        run = await job_market_repo.get_run(self._db, run_id)
        if run is None:
            logger.warning("Job market run %s vanished before it ran", run_id)
            return 0
        if run.status == JobMarketRunStatus.SUCCEEDED.value:
            return run.postings_saved
        started_at = datetime.now(UTC)
        await job_market_repo.update_run(
            self._db,
            run=run,
            values={
                "status": JobMarketRunStatus.RUNNING.value,
                "started_at": started_at,
                "error": None,
            },
        )
        definition = SOURCES.get(run.source)
        if definition is None:
            return await self._mark_failed(run, f"Unknown job market source {run.source!r}")
        try:
            fetcher = self._fetcher or CloakBrowserFetcher.from_settings()
            source_url = definition.listing_url
            html = await fetcher.fetch(source_url)
            postings = parse_listing_page(
                run.source, html, page_url=source_url, observed_at=started_at
            )
            postings = postings[: settings.JOB_MARKET_MAX_POSTINGS]
            rows = [_posting_row(posting, observed_at=started_at) for posting in postings]
            if rows:
                await job_market_repo.upsert_postings(self._db, rows=rows, observed_at=started_at)
            await job_market_repo.update_run(
                self._db,
                run=run,
                values={
                    "status": JobMarketRunStatus.SUCCEEDED.value,
                    "finished_at": datetime.now(UTC),
                    "pages_fetched": 1,
                    "postings_found": len(postings),
                    "postings_saved": len(rows),
                },
            )
            return len(rows)
        except Exception as exc:
            logger.exception("Job market run %s failed", run_id)
            return await self._mark_failed(run, str(exc))

    async def _mark_failed(self, run: JobMarketRun, error: str) -> int:
        await job_market_repo.update_run(
            self._db,
            run=run,
            values={
                "status": JobMarketRunStatus.FAILED.value,
                "finished_at": datetime.now(UTC),
                "error": error[:MAX_ERROR_LENGTH],
            },
        )
        return 0
