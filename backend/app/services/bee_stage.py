"""Staged BEE rows: write a batch, read it back, and purge what expired.

A batch is one table's rows for one revision of one organization. Reads refuse a ref that is for
another organization (reported as not found, so existence is not revealed), another revision or
table, or a batch past its expiry. Rows are returned to the caller only; they are never returned
through a node output, error or log.
"""

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.bee_stage import BeeStageBatch

DEFAULT_TTL = timedelta(hours=1)


class StageRefError(Exception):
    """A staged ref that cannot be read. `code` is the only thing that leaves the service."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


async def stage(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    revision: str,
    table_name: str,
    rows: list[dict[str, Any]],
    now: datetime,
    ttl: timedelta = DEFAULT_TTL,
) -> uuid.UUID:
    """Hold `rows` for `ttl` and return the opaque ref that names them."""
    batch = BeeStageBatch(
        id=uuid.uuid4(),
        organization_id=organization_id,
        revision=revision,
        table_name=table_name,
        row_count=len(rows),
        rows=rows,
        expires_at=now + ttl,
    )
    db.add(batch)
    await db.flush()
    return batch.id


async def read(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    stage_ref: uuid.UUID,
    revision: str,
    table_name: str,
    now: datetime,
) -> list[dict[str, Any]]:
    """The rows behind a ref, if it is this organization's, this revision, and not expired."""
    batch = await db.get(BeeStageBatch, stage_ref)
    if batch is None or batch.organization_id != organization_id:
        raise StageRefError("STAGE_NOT_FOUND")
    if batch.revision != revision:
        raise StageRefError("STAGE_REVISION_MISMATCH")
    if batch.table_name != table_name:
        raise StageRefError("STAGE_TABLE_MISMATCH")
    if batch.expires_at <= now:
        raise StageRefError("STAGE_EXPIRED")
    return list(batch.rows)


async def purge_expired(db: AsyncSession, *, now: datetime) -> int:
    """Delete every batch past its expiry. Returns how many were removed."""
    found = await db.execute(select(BeeStageBatch.id).where(BeeStageBatch.expires_at <= now))
    ids = list(found.scalars())
    if not ids:
        return 0
    await db.execute(delete(BeeStageBatch).where(BeeStageBatch.id.in_(ids)))
    return len(ids)
