"""Data access for staged BEE batches. Stateless: the service decides what may be read."""

import uuid
from datetime import datetime
from typing import Any, cast

from sqlalchemy import delete, select
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.bee_stage import BeeStageBatch


async def create(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    revision: str,
    table_name: str,
    rows: list[dict[str, Any]],
    expires_at: datetime,
) -> BeeStageBatch:
    batch = BeeStageBatch(
        id=uuid.uuid4(),
        organization_id=organization_id,
        revision=revision,
        table_name=table_name,
        row_count=len(rows),
        rows=rows,
        expires_at=expires_at,
    )
    db.add(batch)
    await db.flush()
    await db.refresh(batch)
    return batch


async def get(db: AsyncSession, *, stage_id: uuid.UUID) -> BeeStageBatch | None:
    return await db.get(BeeStageBatch, stage_id)


async def latest(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    revision: str,
    table_name: str,
    now: datetime,
) -> BeeStageBatch | None:
    """The newest unexpired batch of one kind in one organization, or None."""
    return (
        await db.execute(
            select(BeeStageBatch)
            .where(
                BeeStageBatch.organization_id == organization_id,
                BeeStageBatch.revision == revision,
                BeeStageBatch.table_name == table_name,
                BeeStageBatch.expires_at > now,
            )
            .order_by(BeeStageBatch.created_at.desc(), BeeStageBatch.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def delete_expired(
    db: AsyncSession, *, organization_id: uuid.UUID, cutoff: datetime, limit: int
) -> int:
    """Hard-delete up to `limit` of this organization's batches that expired at or before `cutoff`."""
    expiring = (
        select(BeeStageBatch.id)
        .where(
            BeeStageBatch.organization_id == organization_id,
            BeeStageBatch.expires_at <= cutoff,
        )
        .order_by(BeeStageBatch.expires_at)
        .limit(limit)
    )
    result = cast(
        CursorResult[Any],
        await db.execute(delete(BeeStageBatch).where(BeeStageBatch.id.in_(expiring))),
    )
    return int(result.rowcount or 0)
