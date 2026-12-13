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
