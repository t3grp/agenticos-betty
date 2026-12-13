"""Combined quota guard for writes to isolated Betty market snapshots.

Callers supply the already tenant-scoped virtual table. This guard holds the
organization storage lock before the table count lock and never commits.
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


async def combined_record_count_up_to(
    db: AsyncSession, ctx: AuthContext, table: VirtualTable, *, ceiling: int
) -> int:
    """Count ordinary and retained snapshot rows once, capped at the ceiling."""
    if ceiling <= 0:
        return 0
    ordinary = await virtual_table_repo.count_records_up_to(
        db,
        table_id=table.id,
        organization_id=ctx.organization_id,
        ceiling=ceiling,
    )
    remaining = ceiling - ordinary
    if remaining <= 0:
        return ceiling
    snapshots = await snapshot_repo.count_rows_up_to(
        db,
        organization_id=ctx.organization_id,
        virtual_table_id=table.id,
        ceiling=remaining,
    )
    return ordinary + snapshots


async def combined_storage_bytes_up_to(
    db: AsyncSession, *, organization_id, ceiling: int
) -> int:
    """Count ordinary and retained snapshot bytes once, capped at the ceiling."""
    if ceiling <= 0:
        return 0
    ordinary = await virtual_table_repo.storage_bytes(
        db, organization_id=organization_id
    )
    remaining = ceiling - ordinary
    if remaining <= 0:
        return ceiling
    snapshots = await snapshot_repo.storage_bytes_up_to(
        db, organization_id=organization_id, ceiling=remaining
    )
    return ordinary + snapshots


@asynccontextmanager
async def snapshot_write_quota(
    db: AsyncSession, ctx: AuthContext, table: VirtualTable
) -> AsyncGenerator[None]:
    """Serialize and enforce ordinary plus snapshot row and byte ceilings.

    The session must have no pending new, dirty, or deleted state on entry. Put
    every guarded change inside this context. Its savepoint rolls those changes
    back on failure; previously flushed work is outside its scope. The caller
    must roll back the outer transaction after invalid entry or a caught failure.
    This guard never commits, flushes, or discards caller state on entry.
    """
    if db.new or db.dirty or db.deleted:
        raise ValueError("session must be clean before snapshot quota guard")

    if table.organization_id != ctx.organization_id:
        raise ValueError("table organization mismatch")

    # Keep the same lock order as ordinary table mutations: organization storage,
    # then this table's count. Both locks last through the outer transaction.
    await quotas.lock_storage(db, ctx)
    await quotas.lock_record_count(db, table)

    async with db.begin_nested():
        yield
        await db.flush()

        row_limit = settings.TABLES_MAX_RECORDS_PER_TABLE
        combined_rows = await combined_record_count_up_to(
            db, ctx, table, ceiling=row_limit + 1
        )
        if combined_rows > row_limit:
            await quotas.refuse(
                ctx,
                quota="records",
                limit=row_limit,
                message=f"A table may hold at most {row_limit} records",
                target_id=table.id,
            )

        storage_limit = settings.TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION
        combined_bytes = await combined_storage_bytes_up_to(
            db,
            organization_id=ctx.organization_id,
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
                target_id=table.id,
            )
