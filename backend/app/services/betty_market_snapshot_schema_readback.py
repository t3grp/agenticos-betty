"""Resolve importer column IDs from a locked virtual table schema."""

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import virtual_table_repo
from app.services.betty_market_snapshot_schema import resolve_importer_column_ids


_INVALID_REQUEST = "invalid Betty market snapshot schema readback"


async def resolve_locked_importer_column_ids(
    db: AsyncSession,
    *,
    organization_id: object,
    virtual_table_id: object,
    expected_schema_version: object,
) -> dict[str, str]:
    """Read and resolve the table's persisted importer columns in the caller transaction.

    The caller owns the transaction and rollback. This function takes a shared
    lock on the table row so schema edits/archive cannot interleave with the
    current-columns read. Callers doing snapshot writes or quota checks must
    acquire the organization's storage lock first, preserving storage -> table
    lock order. No IDs are accepted from an expected mapping; they come only
    from the locked table's current persisted ColumnDef JSON.
    """
    if (
        not isinstance(organization_id, UUID)
        or not isinstance(virtual_table_id, UUID)
        or type(expected_schema_version) is not int
        or expected_schema_version <= 0
    ):
        raise ValueError(_INVALID_REQUEST)
    if not db.is_active or not db.in_transaction():
        raise RuntimeError("An active caller transaction is required")
    if db.new or db.dirty or db.deleted:
        raise RuntimeError("A clean caller transaction is required")

    table = await virtual_table_repo.get_table(
        db,
        virtual_table_id,
        organization_id=organization_id,
        for_share=True,
    )
    if table is None or table.archived_at is not None:
        raise ValueError(_INVALID_REQUEST)
    actual_schema_version = table.schema_version
    if type(actual_schema_version) is not int or actual_schema_version <= 0:
        raise ValueError(_INVALID_REQUEST)

    columns_by_table = await virtual_table_repo.current_columns(db, tables=[table])
    persisted_columns = columns_by_table.get(table.id)
    if persisted_columns is None:
        raise ValueError(_INVALID_REQUEST)

    try:
        return resolve_importer_column_ids(
            persisted_columns=persisted_columns,
            expected_schema_version=expected_schema_version,
            actual_schema_version=actual_schema_version,
        )
    except ValueError:
        raise ValueError(_INVALID_REQUEST) from None
