"""Quota accounting for isolated Betty market snapshots.

These queries count every retained generation. They are read-only: callers must
serialize quota checks and writes with the organization's storage lock.
"""

from uuid import UUID

from sqlalchemy import Boolean, and_, func, select, union_all
from sqlalchemy.orm import aliased
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import virtual_table_repo
from app.db.models.betty_market_snapshot import (
    BettyMarketSnapshotGeneration,
    BettyMarketSnapshotRegistry,
    BettyMarketSnapshotRow,
)


# Python str.strip() whitespace, passed as an explicit PostgreSQL btrim character set.
PYTHON_STRIP_WHITESPACE = "\t\n\v\f\r \x1c\x1d\x1e\x1f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"


def current_generation_select(
    *, organization_id: UUID, virtual_table_id: UUID
):
    """Build a payload-free selection of the active, current valid generation.

    The registry must be active and point to a complete generation whose sealed
    interval contains statement time. Join selected rows on the full composite
    organization, virtual-table, and snapshot IDs. Compose this selection into
    the same SQL statement that reads rows, with viewer authorization and row-scope
    filters there; this selector alone does not authorize or expose row payloads.
    """
    statement_time = func.statement_timestamp()
    return (
        select(
            BettyMarketSnapshotRegistry.organization_id,
            BettyMarketSnapshotRegistry.virtual_table_id,
            BettyMarketSnapshotGeneration.snapshot_id,
            BettyMarketSnapshotRegistry.revision,
            BettyMarketSnapshotGeneration.expires_at,
        )
        .select_from(BettyMarketSnapshotRegistry)
        .join(
            BettyMarketSnapshotGeneration,
            and_(
                BettyMarketSnapshotGeneration.organization_id
                == BettyMarketSnapshotRegistry.organization_id,
                BettyMarketSnapshotGeneration.virtual_table_id
                == BettyMarketSnapshotRegistry.virtual_table_id,
                BettyMarketSnapshotGeneration.snapshot_id
                == BettyMarketSnapshotRegistry.current_snapshot_id,
            ),
        )
        .where(
            BettyMarketSnapshotRegistry.organization_id == organization_id,
            BettyMarketSnapshotRegistry.virtual_table_id == virtual_table_id,
            BettyMarketSnapshotRegistry.status == "active",
            BettyMarketSnapshotGeneration.status == "complete",
            BettyMarketSnapshotGeneration.sealed_at <= statement_time,
            statement_time < BettyMarketSnapshotGeneration.expires_at,
        )
    )


def v2_candidate_keys_select(
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    view_id: str,
    authorization_predicate: ColumnElement[bool],
):
    """Build a same-statement, payload-free selection of authorized v2 keys.

    Callers must bind the trusted view and actual viewer into the required SQL
    authorization predicate, including current membership, grant, policy,
    environment, and any viewer-specific dimensions. Missing or non-boolean SQL
    predicates are rejected; there is no default-allow path.

    The result includes only the complete row identity and scalar scope keys.
    It excludes payload and values, legacy rows, and rows with missing or blank
    dimensions. Compose it into the same statement that reads rows or counts
    them so authorization and current-generation checks cannot be separated.
    """
    if view_id != "market":
        raise ValueError("The market view is required")
    if (
        isinstance(authorization_predicate, bool)
        or not isinstance(authorization_predicate, ColumnElement)
        or not isinstance(getattr(authorization_predicate, "type", None), Boolean)
    ):
        raise ValueError("A SQL authorization predicate is required")

    row = BettyMarketSnapshotRow
    generation = aliased(BettyMarketSnapshotGeneration)
    current = current_generation_select(
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
    ).subquery("current_market_generation")
    expected_slice_key = func.concat(
        "capability_v2:",
        func.char_length(row.country_code),
        ":",
        row.country_code,
        func.char_length(row.capability_key),
        ":",
        row.capability_key,
        func.char_length(row.sector),
        ":",
        row.sector,
        func.char_length(row.role_family),
        ":",
        row.role_family,
    )
    return (
        select(
            row.organization_id,
            row.virtual_table_id,
            row.snapshot_id,
            row.logical_external_id,
            row.view_id,
            row.slice_key,
            row.country_code,
            row.sector,
            row.role_family,
            row.capability_key,
        )
        .select_from(row)
        .join(
            current,
            and_(
                row.organization_id == current.c.organization_id,
                row.virtual_table_id == current.c.virtual_table_id,
                row.snapshot_id == current.c.snapshot_id,
            ),
        )
        .join(
            generation,
            and_(
                generation.organization_id == row.organization_id,
                generation.virtual_table_id == row.virtual_table_id,
                generation.snapshot_id == row.snapshot_id,
            ),
        )
        .where(
            row.schema_version == 2,
            generation.schema_version == 2,
            row.view_id == view_id,
            row.country_code == "SG",
            row.country_code.is_not(None),
            row.country_code.op("!~")(r"^[[:space:]]*$"),
            row.sector.is_not(None),
            func.btrim(row.sector, PYTHON_STRIP_WHITESPACE) != "",
            func.btrim(row.sector, PYTHON_STRIP_WHITESPACE) == row.sector,
            row.role_family.is_not(None),
            func.btrim(row.role_family, PYTHON_STRIP_WHITESPACE) != "",
            func.btrim(row.role_family, PYTHON_STRIP_WHITESPACE) == row.role_family,
            row.capability_key.is_not(None),
            func.btrim(row.capability_key, PYTHON_STRIP_WHITESPACE) != "",
            func.btrim(row.capability_key, PYTHON_STRIP_WHITESPACE) == row.capability_key,
            func.substr(row.slice_key, 1, len("capability_v2:")) == "capability_v2:",
            func.substr(row.slice_key, len("capability_v2:") + 1).op("!~")(
                r"^[[:space:]]*$"
            ),
            row.slice_key == expected_slice_key,
            row.posting_count >= 5,
            authorization_predicate,
        )
    )



def stored_rows_for_manifest_select(
    *, organization_id: UUID, virtual_table_id: UUID, snapshot_id: str
):
    """Select the complete bounded stored-row projection for one generation.

    This internal SELECT filters only by the explicit organization, virtual-table,
    and snapshot IDs. It returns the twelve manifest-verification fields, with no
    payload or values, in deterministic logical-ID order. The 1001-row limit lets
    the caller detect overflow beyond the verifier's 1000-row maximum.

    Execute this selector in the same transaction as the trusted manifest read
    and pass its full result, mapped by the selected column names, to
    verify_stored_snapshot_manifest. Do not filter rows before verification.
    """
    row = BettyMarketSnapshotRow
    return (
        select(
            row.organization_id,
            row.virtual_table_id,
            row.snapshot_id,
            row.logical_external_id,
            row.schema_version,
            row.view_id,
            row.slice_key,
            row.country_code,
            row.sector,
            row.role_family,
            row.capability_key,
            row.posting_count,
        )
        .where(
            row.organization_id == organization_id,
            row.virtual_table_id == virtual_table_id,
            row.snapshot_id == snapshot_id,
        )
        .order_by(row.logical_external_id.asc())
        .limit(1_001)
    )



def stored_rows_for_content_select(
    *, organization_id: UUID, virtual_table_id: UUID, snapshot_id: str
):
    """Select the complete bounded 14-field content projection for one generation.

    This separate internal SELECT includes payload and values for the content
    verifier. It filters only by explicit organization, virtual-table, and
    snapshot IDs, without pre-filtering rows. The 1001-row limit lets callers
    detect overflow beyond the verifier's 1000-row maximum. Map every selected
    column by name and stream the full result through the incremental content
    verifier while holding the generation lock and the same transaction used for
    the identity-manifest read. Do not release the lock between batches. Keep the
    manifest selector payload-free.
    """
    row = BettyMarketSnapshotRow
    return (
        select(
            row.organization_id,
            row.virtual_table_id,
            row.snapshot_id,
            row.logical_external_id,
            row.schema_version,
            row.view_id,
            row.slice_key,
            row.country_code,
            row.sector,
            row.role_family,
            row.capability_key,
            row.posting_count,
            row.payload,
            row.values,
        )
        .where(
            row.organization_id == organization_id,
            row.virtual_table_id == virtual_table_id,
            row.snapshot_id == snapshot_id,
        )
        .order_by(row.logical_external_id.asc())
        .limit(1_001)
    )


def database_time_select():
    """Read database wall-clock time in its own statement after any lock wait."""
    return select(func.clock_timestamp().label("checked_at"))


def locked_candidate_metadata_select(
    *, organization_id: UUID, virtual_table_id: UUID, snapshot_id: str
):
    """Select fresh candidate metadata and lock its generation row.

    Only explicit metadata columns are returned. Scalar-column projection avoids
    stale ORM identity-map attributes; FOR UPDATE serializes candidate validation
    with writers that take this same generation lock. Read wall-clock
    time in a separate statement after this SELECT returns, because
    statement_timestamp() is fixed before a lock wait.
    """
    return (
        select(
            BettyMarketSnapshotGeneration.organization_id,
            BettyMarketSnapshotGeneration.virtual_table_id,
            BettyMarketSnapshotGeneration.snapshot_id,
            BettyMarketSnapshotGeneration.status,
            BettyMarketSnapshotGeneration.schema_version,
            BettyMarketSnapshotGeneration.expected_row_count,
            BettyMarketSnapshotGeneration.validated_row_count,
            BettyMarketSnapshotGeneration.sealed_at,
            BettyMarketSnapshotGeneration.expires_at,
            BettyMarketSnapshotGeneration.validation_manifest,
            BettyMarketSnapshotGeneration.table_schema_version,
            BettyMarketSnapshotGeneration.content_summary,
        )
        .where(
            BettyMarketSnapshotGeneration.organization_id == organization_id,
            BettyMarketSnapshotGeneration.virtual_table_id == virtual_table_id,
            BettyMarketSnapshotGeneration.snapshot_id == snapshot_id,
        )
        .with_for_update(of=BettyMarketSnapshotGeneration)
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


async def combined_record_count_up_to(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    ceiling: int,
) -> int:
    """Count ordinary and retained snapshot rows once, capped at ceiling.

    Ordinary rows are counted first, then the snapshot query is limited to the
    remaining capacity. For a pre-insert check of N proposed rows, pass the
    configured row limit as the ceiling and refuse when the returned count plus
    N exceeds that limit. In the write guard, proposed rows are flushed inside
    the savepoint first, so pass limit plus one and refuse when the returned
    count is greater than limit. Database errors propagate.
    """
    if ceiling <= 0:
        return 0
    ordinary = await virtual_table_repo.count_records_up_to(
        db,
        table_id=virtual_table_id,
        organization_id=organization_id,
        ceiling=ceiling,
    )
    remaining = ceiling - ordinary
    if remaining <= 0:
        return ceiling
    snapshots = await count_rows_up_to(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        ceiling=remaining,
    )
    return ordinary + snapshots


async def combined_storage_bytes_up_to(
    db: AsyncSession, *, organization_id: UUID, ceiling: int
) -> int:
    """Count ordinary and retained snapshot bytes once, capped at ceiling.

    Ordinary storage is counted first. Snapshot sources receive only the
    remaining capacity; the caller refuses when a ceiling of limit plus one is
    reached. Database errors propagate.
    """
    if ceiling <= 0:
        return 0
    ordinary = await virtual_table_repo.storage_bytes(
        db, organization_id=organization_id
    )
    remaining = ceiling - ordinary
    if remaining <= 0:
        return ceiling
    snapshots = await storage_bytes_up_to(
        db, organization_id=organization_id, ceiling=remaining
    )
    return ordinary + snapshots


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
