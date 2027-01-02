"""Data access for job market runs and postings."""

from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.job_market import JobMarketPosting, JobMarketRun, JobMarketRunStatus


async def create_run(
    db: AsyncSession, *, source: str, requested_by_user_id: UUID | None
) -> JobMarketRun:
    run = JobMarketRun(
        source=source,
        status=JobMarketRunStatus.QUEUED.value,
        requested_by_user_id=requested_by_user_id,
    )
    db.add(run)
    await db.flush()
    await db.refresh(run)
    return run


async def get_run(db: AsyncSession, run_id: UUID) -> JobMarketRun | None:
    result = await db.execute(select(JobMarketRun).where(JobMarketRun.id == run_id))
    return result.scalar_one_or_none()


async def update_run(
    db: AsyncSession, *, run: JobMarketRun, values: dict[str, Any]
) -> JobMarketRun:
    for field, value in values.items():
        setattr(run, field, value)
    await db.flush()
    await db.refresh(run)
    return run


async def list_runs(
    db: AsyncSession, *, source: str | None = None, limit: int = 50
) -> tuple[list[JobMarketRun], int]:
    query = select(JobMarketRun)
    count_query = select(func.count()).select_from(JobMarketRun)
    if source is not None:
        query = query.where(JobMarketRun.source == source)
        count_query = count_query.where(JobMarketRun.source == source)
    query = query.order_by(JobMarketRun.created_at.desc(), JobMarketRun.id.desc()).limit(limit)
    rows = (await db.execute(query)).scalars().all()
    total = (await db.execute(count_query)).scalar_one()
    return list(rows), total


async def active_run_for_source(db: AsyncSession, *, source: str) -> JobMarketRun | None:
    """The queued or running run for a source, if one is in flight."""

    result = await db.execute(
        select(JobMarketRun)
        .where(
            JobMarketRun.source == source,
            JobMarketRun.status.in_(
                (JobMarketRunStatus.QUEUED.value, JobMarketRunStatus.RUNNING.value)
            ),
        )
        .order_by(JobMarketRun.created_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def latest_run_for_source(db: AsyncSession, *, source: str) -> JobMarketRun | None:
    result = await db.execute(
        select(JobMarketRun)
        .where(JobMarketRun.source == source)
        .order_by(JobMarketRun.created_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def upsert_postings(
    db: AsyncSession, *, rows: Sequence[dict[str, Any]], observed_at: datetime
) -> int:
    """Insert or refresh postings by `dedupe_key`; returns how many rows were written."""

    if not rows:
        return 0
    values = [
        {
            **row,
            "first_seen_at": observed_at,
            "last_seen_at": observed_at,
            "updated_at": observed_at,
        }
        for row in rows
    ]
    stmt = pg_insert(JobMarketPosting).values(values)
    stmt = stmt.on_conflict_do_update(
        index_elements=[JobMarketPosting.dedupe_key],
        set_={
            "source_job_id": stmt.excluded.source_job_id,
            "url": stmt.excluded.url,
            "title": stmt.excluded.title,
            "company": stmt.excluded.company,
            "location": stmt.excluded.location,
            "salary_min": stmt.excluded.salary_min,
            "salary_max": stmt.excluded.salary_max,
            "currency": stmt.excluded.currency,
            "employment_type": stmt.excluded.employment_type,
            "posted_at": stmt.excluded.posted_at,
            "description": stmt.excluded.description,
            "raw": stmt.excluded.raw,
            "last_seen_at": stmt.excluded.last_seen_at,
            "updated_at": stmt.excluded.updated_at,
        },
    )
    await db.execute(stmt)
    await db.flush()
    return len(rows)


async def list_postings(
    db: AsyncSession,
    *,
    source: str | None = None,
    company: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> tuple[list[JobMarketPosting], int]:
    query = select(JobMarketPosting)
    count_query = select(func.count()).select_from(JobMarketPosting)
    if source is not None:
        query = query.where(JobMarketPosting.source == source)
        count_query = count_query.where(JobMarketPosting.source == source)
    if company is not None:
        query = query.where(JobMarketPosting.company.ilike(f"%{company}%"))
        count_query = count_query.where(JobMarketPosting.company.ilike(f"%{company}%"))
    query = (
        query.order_by(
            JobMarketPosting.last_seen_at.desc(),
            JobMarketPosting.posted_at.desc().nulls_last(),
            JobMarketPosting.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(query)).scalars().all()
    total = (await db.execute(count_query)).scalar_one()
    return list(rows), total
