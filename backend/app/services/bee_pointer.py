"""The active-revision pointer of a BEE sync table: read it, and move it only under a lock.

The pointer is the record whose external id is the importer's pointer id; its revision is the
`content_revision` column, stored as "none" before the first import. Moving it takes the table's
own row lock, so two promotions of one table serialise: the second reads the first's revision and
is refused, and the pointer keeps the winner. A missing pointer reads as the empty revision.
"""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.virtual_table import VirtualTable
from app.repositories import virtual_table_repo
from app.schemas.virtual_table import TableRead

POINTER_ID = "pointer"
REVISION_LABEL = "content_revision"
UNSET = "none"


async def lock_table(db: AsyncSession, *, table_id: UUID, organization_id: UUID) -> None:
    """Hold the table row until the caller's transaction ends, so pointer moves are serial."""
    await db.execute(
        select(VirtualTable.id)
        .where(VirtualTable.id == table_id, VirtualTable.organization_id == organization_id)
        .with_for_update()
    )


async def revision_of(db: AsyncSession, *, table: TableRead, organization_id: UUID) -> str:
    """The active revision of the table, or "" when no import has set one."""
    record = await virtual_table_repo.get_record_by_external_id(
        db, POINTER_ID, table_id=table.id, organization_id=organization_id
    )
    if record is None:
        return ""
    column = next(
        (c for c in table.columns if not c.archived and c.label.casefold() == REVISION_LABEL),
        None,
    )
    if column is None:
        return ""
    value = record.values.get(str(column.id))
    if value is None or value == UNSET:
        return ""
    return str(value)


def run_log_external_id(workflow_run_id: UUID) -> str:
    """The run-log row one workflow run writes, keyed by the engine's run id. The caller cannot
    name it: a payload's `run_id` is data, so a run that copies another's value gets its own row."""
    return f"run-{workflow_run_id}"


async def run_logged_at(
    db: AsyncSession,
    *,
    table: TableRead,
    organization_id: UUID,
    workflow_run_id: UUID,
    revision: str,
) -> bool:
    """Whether this run's own run-log row already exists at `revision`: the proof that a write is
    a replay of that run's earlier commit, not another run that happens to target the same content."""
    record = await virtual_table_repo.get_record_by_external_id(
        db, run_log_external_id(workflow_run_id), table_id=table.id, organization_id=organization_id
    )
    if record is None:
        return False
    column = next(
        (c for c in table.columns if not c.archived and c.label.casefold() == REVISION_LABEL),
        None,
    )
    if column is None:
        return False
    return str(record.values.get(str(column.id))) == revision
