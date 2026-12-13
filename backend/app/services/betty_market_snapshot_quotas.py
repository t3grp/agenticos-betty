"""Combined quota guard for writes to isolated Betty market snapshots.

The caller supplies a tenant-scoped table object. This guard captures its IDs,
takes the organization storage lock, then re-reads and share-locks the live
table before taking the table count lock. It never commits.
"""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.permissions import AuthContext
from app.db.models.virtual_table import VirtualTable
from app.repositories import betty_market_snapshot as snapshot_repo
from app.repositories import virtual_table_repo
from app.services.virtual_tables import quotas


@asynccontextmanager
async def snapshot_write_quota(
    db: AsyncSession,
    ctx: AuthContext,
    table: VirtualTable,
    *,
    proposed_additions: int = 0,
) -> AsyncGenerator[None]:
    """Serialize and enforce ordinary plus snapshot row and byte ceilings.

    The session must have no pending new, dirty, or deleted state on entry. Put
    every guarded change inside this context. Its savepoint rolls those changes
    back on failure; previously flushed work is outside its scope. The caller
    must roll back the outer transaction after invalid entry or a caught failure.
    This guard never commits, flushes, or discards caller state on entry.

    The lock order is organization storage, live table share lock, then table
    record-count lock. The table is re-read after the storage lock so archiving
    or a schema change cannot make this guard use a stale table object.
    """
    if db.new or db.dirty or db.deleted:
        raise ValueError("session must be clean before snapshot quota guard")

    if type(proposed_additions) is not int or not 0 <= proposed_additions <= 1000:
        raise ValueError("proposed_additions must be an integer from 0 to 1000")

    organization_id = ctx.organization_id
    table_id = table.id

    if table.organization_id != organization_id:
        raise ValueError("table organization mismatch")

    # Match ordinary table mutations: storage first, then the live table and
    # count locks. These locks last through the outer transaction.
    await quotas.lock_storage(db, ctx)
    current_table = await virtual_table_repo.get_table(
        db,
        table_id,
        organization_id=organization_id,
        for_share=True,
    )
    if (
        current_table is None
        or current_table.id != table_id
        or current_table.organization_id != organization_id
        or current_table.archived_at is not None
    ):
        raise ValueError("table unavailable for snapshot quota guard")

    await quotas.lock_record_count(db, current_table)

    row_limit = settings.TABLES_MAX_RECORDS_PER_TABLE
    if proposed_additions > 0:
        held_rows = await snapshot_repo.combined_record_count_up_to(
            db,
            organization_id=organization_id,
            virtual_table_id=table_id,
            ceiling=row_limit,
        )
        if held_rows + proposed_additions > row_limit:
            await quotas.refuse(
                ctx,
                quota="records",
                limit=row_limit,
                message=f"A table may hold at most {row_limit} records",
                target_id=table_id,
            )

    async with db.begin_nested():
        yield
        await db.flush()

        combined_rows = await snapshot_repo.combined_record_count_up_to(
            db,
            organization_id=organization_id,
            virtual_table_id=table_id,
            ceiling=row_limit + 1,
        )
        if combined_rows > row_limit:
            await quotas.refuse(
                ctx,
                quota="records",
                limit=row_limit,
                message=f"A table may hold at most {row_limit} records",
                target_id=table_id,
            )

        storage_limit = settings.TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION
        combined_bytes = await snapshot_repo.combined_storage_bytes_up_to(
            db,
            organization_id=organization_id,
            ceiling=storage_limit + 1,
        )
        if combined_bytes > storage_limit:
            await quotas.refuse(
                ctx,
                quota="storage_bytes",
                limit=storage_limit,
                message=(
                    f"An organization's table payloads may take at most "
                    f"{storage_limit} stored bytes"
                ),
                target_id=table_id,
            )
