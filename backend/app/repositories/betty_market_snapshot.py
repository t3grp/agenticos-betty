"""Quota accounting for isolated Betty market snapshots.

These queries count every retained generation. They are read-only: callers must
serialize quota checks and writes with the organization's storage lock.
"""

from uuid import UUID

from sqlalchemy import func, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.betty_market_snapshot import (
    BettyMarketSnapshotGeneration,
    BettyMarketSnapshotRegistry,
    BettyMarketSnapshotRow,
)


async def count_rows_up_to(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    ceiling: int,
) -> int:
    """Count at most the ceiling retained rows for one table.

    The limited subquery bounds rows materialized for quota checks. A zero or
    negative ceiling returns zero without querying. Database errors propagate.
    """
    if ceiling <= 0:
        return 0
    bounded_rows = (
        select(BettyMarketSnapshotRow.logical_external_id)
        .where(
            BettyMarketSnapshotRow.organization_id == organization_id,
            BettyMarketSnapshotRow.virtual_table_id == virtual_table_id,
        )
        .limit(ceiling)
        .subquery()
    )
    count = await db.scalar(select(func.count()).select_from(bounded_rows))
    return int(count or 0)


async def count_rows(
    db: AsyncSession, *, organization_id: UUID, virtual_table_id: UUID
) -> int:
    """Count retained rows across every generation for one organization and table.

    Rows in staging, invalid, expired, and current generations all count until
    physically removed. No generation join is needed, so rows cannot be multiplied.
    Database errors are allowed to propagate to the caller.
    """
    count = await db.scalar(
        select(func.count(BettyMarketSnapshotRow.logical_external_id)).where(
            BettyMarketSnapshotRow.organization_id == organization_id,
            BettyMarketSnapshotRow.virtual_table_id == virtual_table_id,
        )
    )
    return int(count or 0)


async def storage_bytes_up_to(
    db: AsyncSession, *, organization_id: UUID, ceiling: int
) -> int:
    """Return stored snapshot bytes capped at the ceiling per organization.

    Each physical table is aggregated once and the remaining ceiling is passed
    to the next source. This avoids joins and short-circuits once the cap is
    reached. Empty tables contribute zero; database errors propagate.
    """
    if ceiling <= 0:
        return 0

    total = 0
    for model in (
        BettyMarketSnapshotRow,
        BettyMarketSnapshotGeneration,
        BettyMarketSnapshotRegistry,
    ):
        remaining = ceiling - total
        if remaining <= 0:
            break
        source_bytes = await db.scalar(
            select(
                func.coalesce(
                    func.sum(func.pg_column_size(model.__table__.table_valued())),
                    0,
                )
            ).where(model.organization_id == organization_id)
        )
        total += min(int(source_bytes or 0), remaining)
    return total


async def storage_bytes(db: AsyncSession, *, organization_id: UUID) -> int:
    """Return stored bytes across all snapshot rows and their metadata per tenant.

    Each table is aggregated independently before the totals are combined. This
    includes retained generations and registries without a join that could
    multiply rows. Empty tables contribute zero; database failures propagate.
    """
    totals = union_all(
        select(
            func.coalesce(
                func.sum(
                    func.pg_column_size(
                        BettyMarketSnapshotRow.__table__.table_valued()
                    )
                ),
                0,
            ).label("bytes")
        ).where(BettyMarketSnapshotRow.organization_id == organization_id),
        select(
            func.coalesce(
                func.sum(
                    func.pg_column_size(
                        BettyMarketSnapshotGeneration.__table__.table_valued()
                    )
                ),
                0,
            ).label("bytes")
        ).where(BettyMarketSnapshotGeneration.organization_id == organization_id),
        select(
            func.coalesce(
                func.sum(
                    func.pg_column_size(
                        BettyMarketSnapshotRegistry.__table__.table_valued()
                    )
                ),
                0,
            ).label("bytes")
        ).where(BettyMarketSnapshotRegistry.organization_id == organization_id),
    ).subquery()
    total = await db.scalar(
        select(func.coalesce(func.sum(totals.c.bytes), 0))
    )
    return int(total)
