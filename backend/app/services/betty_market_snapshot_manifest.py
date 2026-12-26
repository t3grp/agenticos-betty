"""Pure comparison of a trusted v1 snapshot manifest with stored row projections.

This module performs no database access. The caller must supply the complete,
bounded projection for exactly one generation from a transactionally consistent read.
"""

import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from typing import TypeAlias
from uuid import UUID


Row: TypeAlias = Mapping[str, object]
MAX_ROWS = 1_000
MAX_JOINED_ID_LENGTH = 255
MAX_SIGNED_INTEGER = 2_147_483_647
MANIFEST_VERSION = 1
ROW_SCHEMA_VERSION = 2
SNAPSHOT_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
CAPABILITY_SLICE_PREFIX = "capability_v2:"
MANIFEST_FIELDS = frozenset(
    {
        "schema_version",
        "organization_id",
        "virtual_table_id",
        "generation",
        "total_row_count",
        "capability_plan_sha256",
        "capability_plan_entry_count",
    }
)
STORED_ROW_FIELDS = frozenset(
    {
        "organization_id",
        "virtual_table_id",
        "snapshot_id",
        "logical_external_id",
        "schema_version",
        "view_id",
        "slice_key",
        "country_code",
        "sector",
        "role_family",
        "capability_key",
        "posting_count",
    }
)
LEGACY_PAIRS = frozenset(
    {
        ("pipeline", "demand_status"),
        ("pipeline", "supply_stage"),
        ("clients", "client_demand"),
        ("clients", "company_postings"),
        ("market", "sector_pulse"),
        ("market", "source_postings"),
        ("market", "skill_demand"),
        ("signals", "ranked_signals"),
        ("signals", "talent_flow"),
        ("signals", "competitor_watch"),
        ("signals", "sentiment_signals"),
        ("signals", "tension_scores"),
        ("signals", "review_sentiment"),
    }
)


class SnapshotManifestError(ValueError):
    """Raised when a trusted manifest and stored generation do not agree."""


def _fail(reason: str) -> None:
    """Raise a fixed error without echoing row values, IDs, or counts."""
    raise SnapshotManifestError(f"stored snapshot verification failed: {reason}") from None


def _clean_text(value: object) -> str | None:
    if isinstance(value, str) and value and value == value.strip():
        return value
    return None


def _valid_snapshot_id(value: object) -> bool:
    return isinstance(value, str) and SNAPSHOT_ID_PATTERN.fullmatch(value) is not None


def _canonical_capability_slice_key(
    *, country_code: str, capability_key: str, sector: str, role_family: str
) -> str:
    """Mirror the preflight's Python-length-prefixed key encoding exactly."""
    parts = (country_code, capability_key, sector, role_family)
    if any(_clean_text(part) is None for part in parts):
        _fail("invalid capability dimensions")
    return CAPABILITY_SLICE_PREFIX + "".join(f"{len(part)}:{part}" for part in parts)


def _joined_id(view_id: str, slice_key: str) -> str:
    joined = f"{view_id}|{slice_key}"
    if len(joined) > MAX_JOINED_ID_LENGTH:
        _fail("joined ID exceeds limit")
    return joined


def _manifest_digest(generation: str, entries: Sequence[dict[str, object]]) -> str:
    plan = {
        "schema_version": MANIFEST_VERSION,
        "generation": generation,
        "entries": list(entries),
    }
    try:
        encoded = json.dumps(
            plan, separators=(",", ":"), ensure_ascii=False
        ).encode("utf-8")
    except Exception:
        _fail("plan serialization failed")
    return hashlib.sha256(encoded).hexdigest()


def verify_stored_snapshot_manifest(
    *,
    expected_organization_id: UUID,
    expected_virtual_table_id: UUID,
    expected_generation: str,
    expected_total_row_count: int,
    trusted_manifest: Mapping[str, object],
    stored_rows: Sequence[Row],
) -> None:
    """Fail unless one complete stored generation matches its trusted v1 manifest.

    The manifest has exactly schema_version, organization_id, virtual_table_id,
    generation, total_row_count, capability_plan_sha256 and
    capability_plan_entry_count. Its v1 digest covers the generation and sorted
    capability (view_id, slice_key, posting_count) entries using compact UTF-8 JSON,
    ensure_ascii=False, and separators (",", ":"). The row projection must contain
    all rows for this one generation, not a filtered subset. It must contain every
    fixed legacy pair; a suppressed capability set may be empty and is still hashed.
    This pure check does not perform a transaction or database read.
    """
    if not isinstance(expected_organization_id, UUID) or not isinstance(
        expected_virtual_table_id, UUID
    ):
        _fail("invalid expected identity")
    if not _valid_snapshot_id(expected_generation):
        _fail("invalid expected generation")
    if (
        not isinstance(expected_total_row_count, int)
        or isinstance(expected_total_row_count, bool)
        or not len(LEGACY_PAIRS) <= expected_total_row_count <= MAX_ROWS
    ):
        _fail("invalid expected row count")
    if (
        not isinstance(trusted_manifest, Mapping)
        or set(trusted_manifest) != MANIFEST_FIELDS
    ):
        _fail("invalid manifest shape")

    org_text = str(expected_organization_id)
    table_text = str(expected_virtual_table_id)
    if (
        type(trusted_manifest.get("schema_version")) is not int
        or trusted_manifest["schema_version"] != MANIFEST_VERSION
        or trusted_manifest.get("organization_id") != org_text
        or trusted_manifest.get("virtual_table_id") != table_text
        or trusted_manifest.get("generation") != expected_generation
        or type(trusted_manifest.get("total_row_count")) is not int
        or trusted_manifest["total_row_count"] != expected_total_row_count
    ):
        _fail("manifest identity or row count mismatch")

    expected_digest = trusted_manifest.get("capability_plan_sha256")
    expected_entries = trusted_manifest.get("capability_plan_entry_count")
    if (
        not isinstance(expected_digest, str)
        or re.fullmatch(r"[0-9a-f]{64}", expected_digest) is None
        or type(expected_entries) is not int
        or not 0 <= expected_entries <= MAX_ROWS
    ):
        _fail("invalid manifest capability summary")
    if (
        isinstance(stored_rows, (str, bytes, bytearray))
        or not isinstance(stored_rows, Sequence)
        or len(stored_rows) != expected_total_row_count
        or len(stored_rows) > MAX_ROWS
    ):
        _fail("stored row set is incomplete")

    seen_keys: set[tuple[str, str]] = set()
    seen_joined_ids: set[str] = set()
    seen_legacy: set[tuple[str, str]] = set()
    capability_counts: dict[tuple[str, str], int] = {}

    for row in stored_rows:
        if not isinstance(row, Mapping) or set(row) != STORED_ROW_FIELDS:
            _fail("invalid stored row projection")
        if (
            row.get("organization_id") != expected_organization_id
            or row.get("virtual_table_id") != expected_virtual_table_id
            or row.get("snapshot_id") != expected_generation
            or type(row.get("schema_version")) is not int
            or row["schema_version"] != ROW_SCHEMA_VERSION
        ):
            _fail("stored row identity mismatch")

        view_id = _clean_text(row.get("view_id"))
        slice_key = _clean_text(row.get("slice_key"))
        if view_id is None or slice_key is None:
            _fail("invalid stored row key")
        joined_id = _joined_id(view_id, slice_key)
        if row.get("logical_external_id") != joined_id:
            _fail("stored logical ID mismatch")
        key = (view_id, slice_key)
        if key in seen_keys or joined_id in seen_joined_ids:
            _fail("duplicate stored row key")
        seen_keys.add(key)
        seen_joined_ids.add(joined_id)

        country_code = row.get("country_code")
        sector = row.get("sector")
        role_family = row.get("role_family")
        capability_key = row.get("capability_key")
        posting_count = row.get("posting_count")
        if country_code != "SG":
            _fail("invalid stored country")
        if slice_key.startswith(CAPABILITY_SLICE_PREFIX):
            if (
                view_id != "market"
                or _clean_text(sector) is None
                or _clean_text(role_family) is None
                or _clean_text(capability_key) is None
                or type(posting_count) is not int
                or not 5 <= posting_count <= MAX_SIGNED_INTEGER
            ):
                _fail("invalid stored capability row")
            canonical_key = _canonical_capability_slice_key(
                country_code="SG",
                capability_key=capability_key,
                sector=sector,
                role_family=role_family,
            )
            if slice_key != canonical_key:
                _fail("non-canonical stored capability key")
            capability_counts[key] = posting_count
        else:
            if key not in LEGACY_PAIRS:
                _fail("unknown stored row key")
            if any(
                row[field] is not None
                for field in ("sector", "role_family", "capability_key", "posting_count")
            ):
                _fail("invalid stored legacy scope")
            seen_legacy.add(key)

    if seen_legacy != LEGACY_PAIRS:
        _fail("mandatory legacy rows missing")
    if len(capability_counts) != expected_entries:
        _fail("capability entry count mismatch")

    entries = [
        {"view_id": view_id, "slice_key": slice_key, "posting_count": count}
        for (view_id, slice_key), count in sorted(capability_counts.items())
    ]
    if _manifest_digest(expected_generation, entries) != expected_digest:
        _fail("capability digest mismatch")
