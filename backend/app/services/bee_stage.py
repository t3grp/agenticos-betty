"""Staged BEE payloads and rows, read back only under the organization and revision that wrote them.

Two kinds of batch: the input payload, staged through `stage_payload` before a run is created (so a
run input holds only the ref), and each table's rows, staged by the intake step. Reads refuse a ref
for another organization (reported as not found), another revision or table, or a batch past its
expiry. Expired batches are hard-deleted by the retention sweep (`app/services/retention.py`).
"""

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError
from app.core.permissions import AuthContext, Perm, role_has
from app.repositories import bee_stage as bee_stage_repo

DEFAULT_TTL = timedelta(hours=1)
PAYLOAD_TABLE = "input_payload"
PAYLOAD_REVISION = "input"


class StageRefError(Exception):
    """A staged ref that cannot be read. `code` is the only thing that leaves the service."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


async def stage_payload(
    db: AsyncSession,
    auth: AuthContext,
    payload: dict[str, Any],
    *,
    now: datetime,
    ttl: timedelta = DEFAULT_TTL,
) -> uuid.UUID:
    """Hold an input payload for one run, for a principal who may write tables in the organization."""
    if not role_has(auth.role, Perm.TABLES_EDIT):
        raise AuthorizationError(message="You cannot stage BEE data in this organization")
    return await stage(
        db,
        organization_id=auth.organization_id,
        revision=PAYLOAD_REVISION,
        table_name=PAYLOAD_TABLE,
        rows=[payload],
        now=now,
        ttl=ttl,
    )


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
    batch = await bee_stage_repo.create(
        db,
        organization_id=organization_id,
        revision=revision,
        table_name=table_name,
        rows=rows,
        expires_at=now + ttl,
    )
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
    batch = await bee_stage_repo.get(db, stage_id=stage_ref)
    if batch is None or batch.organization_id != organization_id:
        raise StageRefError("STAGE_NOT_FOUND")
    if batch.revision != revision:
        raise StageRefError("STAGE_REVISION_MISMATCH")
    if batch.table_name != table_name:
        raise StageRefError("STAGE_TABLE_MISMATCH")
    if batch.expires_at <= now:
        raise StageRefError("STAGE_EXPIRED")
    return list(batch.rows)


async def read_payload(
    db: AsyncSession, *, organization_id: uuid.UUID, stage_ref: uuid.UUID, now: datetime
) -> dict[str, Any]:
    """The input payload a run was started with, by its ref."""
    rows = await read(
        db,
        organization_id=organization_id,
        stage_ref=stage_ref,
        revision=PAYLOAD_REVISION,
        table_name=PAYLOAD_TABLE,
        now=now,
    )
    return rows[0]


async def read_latest_payload(
    db: AsyncSession, *, organization_id: uuid.UUID, now: datetime
) -> dict[str, Any]:
    """The newest unexpired staged payload in the organization, for a scheduled tick.

    Fail-closed: when the producer staged nothing fresh for this tick there is no
    fallback to an older or expired payload - the run fails and nothing is written.
    The batch is not consumed: a run that fails before the pointer moves may be
    retried against the same payload while it is unexpired, and a payload whose
    revision is already active is refused at promote, never re-ingested.
    """
    batch = await bee_stage_repo.latest(
        db,
        organization_id=organization_id,
        revision=PAYLOAD_REVISION,
        table_name=PAYLOAD_TABLE,
        now=now,
    )
    if batch is None:
        raise StageRefError("BEE_SOURCE_NOT_STAGED")
    return batch.rows[0]
