"""Read back and verify one stored Betty market snapshot generation.

This service performs a bounded read only. Callers own the active transaction,
any required organization/table lock, and rollback on every failure.
"""

from collections.abc import Mapping
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.betty_market_snapshot import stored_rows_for_manifest_select
from app.services.betty_market_snapshot_manifest import (
    LEGACY_PAIRS,
    MAX_ROWS,
    SNAPSHOT_ID_PATTERN,
    verify_stored_snapshot_manifest,
)


async def verify_stored_snapshot_readback(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    total_row_count: int,
    trusted_manifest: Mapping[str, object],
) -> None:
    """Compare the complete stored projection to a trusted manifest.

    Requires an already active, clean caller-owned transaction. The caller must
    read the trusted manifest in that same transaction and acquire any required
    locks before calling this function. The full bounded projection is read by
    organization, virtual table, and generation, then passed unchanged as
    mappings to the pure verifier. No filtering or partial verification occurs.

    Database and verification failures propagate. This function neither commits
    nor rolls back; the caller must roll back the transaction on any failure.
    """
    if not db.is_active or not db.in_transaction():
        raise RuntimeError("An active caller transaction is required")
    if db.new or db.dirty or db.deleted:
        raise RuntimeError("A clean caller transaction is required")
    if not isinstance(organization_id, UUID) or not isinstance(
        virtual_table_id, UUID
    ):
        raise ValueError("Explicit organization and virtual table UUIDs are required")
    if (
        not isinstance(generation, str)
        or SNAPSHOT_ID_PATTERN.fullmatch(generation) is None
        or not isinstance(total_row_count, int)
        or isinstance(total_row_count, bool)
        or not len(LEGACY_PAIRS) <= total_row_count <= MAX_ROWS
    ):
        raise ValueError("Explicit bounded generation and row count are required")
    if not isinstance(trusted_manifest, Mapping):
        raise ValueError("A trusted manifest is required")

    statement = stored_rows_for_manifest_select(
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        snapshot_id=generation,
    )
    result = await db.execute(statement)
    stored_rows = result.mappings().all()
    verify_stored_snapshot_manifest(
        expected_organization_id=organization_id,
        expected_virtual_table_id=virtual_table_id,
        expected_generation=generation,
        expected_total_row_count=total_row_count,
        trusted_manifest=trusted_manifest,
        stored_rows=stored_rows,
    )
