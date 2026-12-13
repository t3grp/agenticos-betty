"""Read back and verify one stored Betty market snapshot generation.

This service performs a bounded read only. Callers own the active transaction,
any required organization/table lock, and rollback on every failure.
"""

import re
from collections.abc import Mapping, Sequence
from datetime import datetime
from types import MappingProxyType
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings

from app.repositories.betty_market_snapshot import (
    stored_rows_for_content_select,
    stored_rows_for_manifest_select,
)
from app.services.betty_market_snapshot_content import (
    CONTENT_SUMMARY_VERSION,
    ROW_FIELDS,
    SUMMARY_FIELDS,
    StoredSnapshotContentVerifier,
)
from app.services.betty_market_snapshot_schema_readback import (
    resolve_locked_importer_column_ids,
)
from app.services.betty_market_snapshot_manifest import (
    LEGACY_PAIRS,
    MANIFEST_FIELDS,
    MANIFEST_VERSION,
    MAX_ROWS,
    ROW_SCHEMA_VERSION,
    SNAPSHOT_ID_PATTERN,
    verify_stored_snapshot_manifest,
)


_INVALID_SCHEMA_READBACK = "invalid Betty market snapshot schema readback"
_INVALID_CONTENT_SUMMARY = "A complete trusted content summary is required"


def _validate_readback_request(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    total_row_count: int,
    trusted_manifest: object,
    configured_record_limit_bytes: int,
) -> Mapping[str, object]:
    """Fail closed before any SQL and return the explicitly trusted manifest."""
    if (
        type(configured_record_limit_bytes) is not int
        or configured_record_limit_bytes <= 0
    ):
        raise ValueError("A valid configured record size limit is required")
    if not isinstance(trusted_manifest, Mapping):
        raise ValueError("A complete trusted manifest is required")
    try:
        trusted_values = dict(trusted_manifest)
    except Exception as exc:
        raise ValueError("A complete trusted manifest is required") from exc
    trusted = MappingProxyType(trusted_values)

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
    if set(trusted) != MANIFEST_FIELDS:
        raise ValueError("A complete trusted manifest is required")
    if (
        type(trusted["schema_version"]) is not int
        or trusted["schema_version"] != MANIFEST_VERSION
        or type(trusted["organization_id"]) is not str
        or trusted["organization_id"] != str(organization_id)
        or type(trusted["virtual_table_id"]) is not str
        or trusted["virtual_table_id"] != str(virtual_table_id)
        or type(trusted["generation"]) is not str
        or trusted["generation"] != generation
        or type(trusted["total_row_count"]) is not int
        or trusted["total_row_count"] != total_row_count
        or type(trusted["capability_plan_sha256"]) is not str
        or re.fullmatch(
            r"[0-9a-f]{64}", trusted["capability_plan_sha256"]
        )
        is None
        or type(trusted["capability_plan_entry_count"]) is not int
        or not 0 <= trusted["capability_plan_entry_count"] <= MAX_ROWS
    ):
        raise ValueError("Trusted manifest fields are invalid")
    return trusted


def _aware_datetime(value: object) -> bool:
    return isinstance(value, datetime) and value.utcoffset() is not None


def _same_manifest(stored: object, trusted: Mapping[str, object]) -> bool:
    """Compare the fixed manifest fields with exact types as well as values."""
    return (
        isinstance(stored, Mapping)
        and set(stored) == MANIFEST_FIELDS
        and all(
            type(stored[field]) is type(trusted[field])
            and stored[field] == trusted[field]
            for field in MANIFEST_FIELDS
        )
    )


def _freeze_content_summary(
    value: object, *, expected_total_row_count: int
) -> Mapping[str, object]:
    """Copy only the bounded, fixed content-summary shape before any await."""
    try:
        if not isinstance(value, Mapping) or len(value) != len(SUMMARY_FIELDS):
            raise ValueError(_INVALID_CONTENT_SUMMARY)
        summary_keys = tuple(value.keys())
        if (
            len(summary_keys) != len(SUMMARY_FIELDS)
            or any(type(key) is not str for key in summary_keys)
            or frozenset(summary_keys) != SUMMARY_FIELDS
        ):
            raise ValueError(_INVALID_CONTENT_SUMMARY)

        schema_version = value["schema_version"]
        organization_id = value["organization_id"]
        virtual_table_id = value["virtual_table_id"]
        generation = value["generation"]
        summary_sha256 = value["sha256"]
        if (
            type(schema_version) is not int
            or schema_version != CONTENT_SUMMARY_VERSION
            or type(organization_id) is not str
            or len(organization_id) != 36
            or type(virtual_table_id) is not str
            or len(virtual_table_id) != 36
            or type(generation) is not str
            or not 1 <= len(generation) <= 128
            or type(summary_sha256) is not str
            or re.fullmatch(r"[0-9a-f]{64}", summary_sha256) is None
        ):
            raise ValueError(_INVALID_CONTENT_SUMMARY)

        raw_column_ids = value["column_ids"]
        if (
            not isinstance(raw_column_ids, Mapping)
            or len(raw_column_ids) != len(ROW_FIELDS)
        ):
            raise ValueError(_INVALID_CONTENT_SUMMARY)
        column_keys = tuple(raw_column_ids.keys())
        if (
            len(column_keys) != len(ROW_FIELDS)
            or any(type(key) is not str for key in column_keys)
            or frozenset(column_keys) != ROW_FIELDS
        ):
            raise ValueError(_INVALID_CONTENT_SUMMARY)
        column_ids: dict[str, str] = {}
        for field in ROW_FIELDS:
            column_id = raw_column_ids[field]
            if type(column_id) is not str or len(column_id) != 36:
                raise ValueError(_INVALID_CONTENT_SUMMARY)
            column_ids[field] = column_id

        raw_hashes = value["row_hashes"]
        if (
            isinstance(raw_hashes, (str, bytes, bytearray))
            or not isinstance(raw_hashes, Sequence)
            or type(expected_total_row_count) is not int
            or not 0 <= expected_total_row_count <= MAX_ROWS
            or len(raw_hashes) != expected_total_row_count
            or len(raw_hashes) > MAX_ROWS
        ):
            raise ValueError(_INVALID_CONTENT_SUMMARY)
        row_hashes: list[str] = []
        for index in range(expected_total_row_count):
            row_hash = raw_hashes[index]
            if (
                type(row_hash) is not str
                or re.fullmatch(r"[0-9a-f]{64}", row_hash) is None
            ):
                raise ValueError(_INVALID_CONTENT_SUMMARY)
            row_hashes.append(row_hash)

        return MappingProxyType(
            {
                "schema_version": schema_version,
                "organization_id": organization_id,
                "virtual_table_id": virtual_table_id,
                "generation": generation,
                "column_ids": MappingProxyType(column_ids),
                "row_hashes": tuple(row_hashes),
                "sha256": summary_sha256,
            }
        )
    except Exception:
        raise ValueError(_INVALID_CONTENT_SUMMARY) from None


def _same_json_evidence(stored: object, trusted: object) -> bool:
    """Compare JSON recursively without Python's bool/int equality shortcut."""
    if isinstance(stored, Mapping) and isinstance(trusted, Mapping):
        return set(stored) == set(trusted) and all(
            _same_json_evidence(stored[key], trusted[key]) for key in trusted
        )
    if (
        isinstance(stored, Sequence)
        and not isinstance(stored, (str, bytes, bytearray))
        and isinstance(trusted, Sequence)
        and not isinstance(trusted, (str, bytes, bytearray))
    ):
        return len(stored) == len(trusted) and all(
            _same_json_evidence(left, right)
            for left, right in zip(stored, trusted)
        )
    return type(stored) is type(trusted) and stored == trusted


async def verify_sealed_candidate_readback(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    total_row_count: int,
    trusted_manifest: Mapping[str, object],
    trusted_content_summary: Mapping[str, object],
    expected_column_ids: Mapping[str, str],
    expected_schema_version: int,
) -> None:
    """Lock and verify a complete, unexpired v2 candidate in the caller transaction.

    The generation metadata is selected fresh under FOR UPDATE, then its strict
    identity manifest, row totals, table schema version, and content summary are
    compared with independent trusted evidence. The content summary is privately
    frozen before SQL and the same copy is passed to the verifier and metadata
    comparison. The expected column IDs are copied and validated before SQL, then
    compared with every importer ID from the persisted table under its share
    lock before the generation lock is taken. The configured record byte limit
    comes from settings.
    The full bounded projection is then streamed and verified while the
    generation lock and transaction remain held. Callers must serialize
    candidate row writes on this same generation lock and recheck expiry at
    promotion. This function does not promote, commit, or roll back. The caller
    owns writer locks and must roll back on every failure.
    """
    trusted = _validate_readback_request(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        generation=generation,
        total_row_count=total_row_count,
        trusted_manifest=trusted_manifest,
        configured_record_limit_bytes=settings.TABLES_MAX_RECORD_BYTES,
    )
    if type(expected_schema_version) is not int or expected_schema_version <= 0:
        raise ValueError(_INVALID_SCHEMA_READBACK)
    frozen_content_summary = _freeze_content_summary(
        trusted_content_summary,
        expected_total_row_count=total_row_count,
    )
    # Copy the expected IDs before any await, then validate all trusted evidence.
    if not isinstance(expected_column_ids, Mapping):
        raise ValueError(_INVALID_SCHEMA_READBACK)
    try:
        frozen_expected_column_ids = MappingProxyType(dict(expected_column_ids))
    except Exception:
        raise ValueError(_INVALID_SCHEMA_READBACK) from None
    content_verifier = StoredSnapshotContentVerifier(
        expected_organization_id=organization_id,
        expected_virtual_table_id=virtual_table_id,
        expected_generation=generation,
        expected_total_row_count=total_row_count,
        trusted_content_summary=frozen_content_summary,
        expected_column_ids=frozen_expected_column_ids,
        configured_record_limit_bytes=settings.TABLES_MAX_RECORD_BYTES,
    )
    # Lock the table and compare every persisted importer ID before the
    # generation lock, preserving storage -> table -> generation lock order.
    actual_column_ids = await resolve_locked_importer_column_ids(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        expected_schema_version=expected_schema_version,
    )
    if actual_column_ids != dict(frozen_expected_column_ids):
        raise ValueError(_INVALID_SCHEMA_READBACK)

    from app.repositories.betty_market_snapshot import (
        locked_candidate_metadata_select,
    )

    result = await db.execute(
        locked_candidate_metadata_select(
            organization_id=organization_id,
            virtual_table_id=virtual_table_id,
            snapshot_id=generation,
        )
    )
    candidate = result.mappings().one_or_none()
    if candidate is None:
        raise ValueError("No candidate generation was found")

    # statement_timestamp() would predate any wait on the row lock. Read the
    # wall clock in a new statement only after the locked metadata is returned.
    from app.repositories.betty_market_snapshot import database_time_select

    time_result = await db.execute(database_time_select())
    checked_at = time_result.scalar_one()
    if (
        candidate["organization_id"] != organization_id
        or candidate["virtual_table_id"] != virtual_table_id
        or candidate["snapshot_id"] != generation
        or candidate["status"] != "complete"
        or type(candidate["schema_version"]) is not int
        or candidate["schema_version"] != ROW_SCHEMA_VERSION
        or type(candidate["expected_row_count"]) is not int
        or candidate["expected_row_count"] != total_row_count
        or type(candidate["validated_row_count"]) is not int
        or candidate["validated_row_count"] != total_row_count
        or not _aware_datetime(candidate["sealed_at"])
        or not _aware_datetime(candidate["expires_at"])
        or not _aware_datetime(checked_at)
        or not candidate["sealed_at"] <= checked_at < candidate["expires_at"]
        or type(candidate["table_schema_version"]) is not int
        or candidate["table_schema_version"] != expected_schema_version
        or not _same_json_evidence(
            candidate["content_summary"], frozen_content_summary
        )
        or not _same_manifest(candidate["validation_manifest"], trusted)
    ):
        raise ValueError("Candidate metadata does not match trusted evidence")

    await _verify_stored_snapshot_readback(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        generation=generation,
        total_row_count=total_row_count,
        trusted=trusted,
        content_verifier=content_verifier,
    )


async def verify_stored_snapshot_readback(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    total_row_count: int,
    trusted_manifest: Mapping[str, object],
    trusted_content_summary: Mapping[str, object],
    expected_column_ids: Mapping[str, str],
    configured_record_limit_bytes: int,
) -> None:
    """Compare the complete stored projection to a trusted manifest.

    Requires an already active, clean caller-owned transaction. The caller must
    read the trusted manifest in that same transaction and acquire any required
    locks before calling this function. The full bounded projection is read by
    organization, virtual table, and generation, then passed unchanged as
    mappings to the pure verifier. No filtering or partial verification occurs.

    The caller must separately lock/read the actual column map and provide it
    explicitly; there is no inferred or default mapping. The configured record
    byte limit is also explicit. After identity-manifest verification, stream the
    full content projection in bounded batches through the pure content verifier.
    Database and verification failures propagate. This function neither commits
    nor rolls back; the caller must roll back the transaction on any failure.
    """
    trusted = _validate_readback_request(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        generation=generation,
        total_row_count=total_row_count,
        trusted_manifest=trusted_manifest,
        configured_record_limit_bytes=configured_record_limit_bytes,
    )
    frozen_content_summary = _freeze_content_summary(
        trusted_content_summary,
        expected_total_row_count=total_row_count,
    )
    # Validate and freeze the actual column map and byte limit before any SQL.
    content_verifier = StoredSnapshotContentVerifier(
        expected_organization_id=organization_id,
        expected_virtual_table_id=virtual_table_id,
        expected_generation=generation,
        expected_total_row_count=total_row_count,
        trusted_content_summary=frozen_content_summary,
        expected_column_ids=expected_column_ids,
        configured_record_limit_bytes=configured_record_limit_bytes,
    )
    await _verify_stored_snapshot_readback(
        db,
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        generation=generation,
        total_row_count=total_row_count,
        trusted=trusted,
        content_verifier=content_verifier,
    )


async def _verify_stored_snapshot_readback(
    db: AsyncSession,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    total_row_count: int,
    trusted: Mapping[str, object],
    content_verifier: StoredSnapshotContentVerifier,
) -> None:
    """Read identity and content projections inside the caller's locked transaction."""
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
        trusted_manifest=trusted,
        stored_rows=stored_rows,
    )

    content_statement = stored_rows_for_content_select(
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        snapshot_id=generation,
    ).execution_options(yield_per=100)
    stream = await db.stream(content_statement)
    try:
        async for stored_row in stream.mappings():
            content_verifier.add_row(stored_row)
        content_verifier.finish()
    finally:
        await stream.close()
