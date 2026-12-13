"""Offline preflight for a complete, single-generation Singapore market snapshot.

The caller must supply expected keys from an independent manifest or plan, never
from the candidate rows. This module validates only; it does not read data,
write tables, or connect to the importer.
"""

import json
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import TypeAlias
from uuid import UUID


Row: TypeAlias = Mapping[str, object]
MAX_ROWS = 1_000
MAX_JOINED_ID_LENGTH = 255
MAX_RECORD_BYTES = 1_000_000
MAX_SIGNED_INTEGER = 2_147_483_647
SNAPSHOT_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
CAPABILITY_SLICE_PREFIX = "capability_v2:"
ROW_ORDER = (
    "view_id",
    "slice_key",
    "country_code",
    "payload",
    "sector",
    "role_family",
    "capability_key",
    "posting_count",
    "snapshot_id",
)
ROW_FIELDS = frozenset(ROW_ORDER)
IDENTITY_FIELDS = frozenset(
    {"view_id", "slice_key", "country_code", "sector", "role_family", "capability_key", "snapshot_id"}
)
IMPORTER_COLUMN_TYPES = {
    "view_id": "long_text",
    "slice_key": "long_text",
    "country_code": "long_text",
    "payload": "long_text",
    "sector": "long_text",
    "role_family": "long_text",
    "capability_key": "long_text",
    "posting_count": "integer",
    "snapshot_id": "long_text",
}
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


class SnapshotPreflightError(ValueError):
    """Raised when a candidate snapshot is incomplete or malformed."""


def _fail(reason: str) -> None:
    """Raise a safe error that never includes row values or identifiers."""
    raise SnapshotPreflightError(f"snapshot preflight failed: {reason}") from None


def _is_int(value: object, *, minimum: int) -> bool:
    """Accept an actual integer only; bool is an int subclass and is excluded."""
    return isinstance(value, int) and not isinstance(value, bool) and value >= minimum


def _valid_snapshot_id(value: object) -> bool:
    """Match the snapshot model's bounded identifier with a full-string match."""
    return isinstance(value, str) and SNAPSHOT_ID_PATTERN.fullmatch(value) is not None


def _clean_text(value: object) -> str | None:
    if isinstance(value, str) and value and value == value.strip():
        return value
    return None


def canonical_capability_slice_key(
    *,
    country_code: str,
    capability_key: str,
    sector: str,
    role_family: str,
) -> str:
    """Encode one capability cell with an unambiguous length-prefixed key."""
    parts = (country_code, capability_key, sector, role_family)
    if any(_clean_text(part) is None for part in parts):
        _fail("invalid capability key components")
    encoded = "".join(f"{len(part)}:{part}" for part in parts)
    return f"{CAPABILITY_SLICE_PREFIX}{encoded}"


def _row_key(row: Row) -> tuple[str, str]:
    view_id = _clean_text(row.get("view_id"))
    slice_key = _clean_text(row.get("slice_key"))
    if view_id is None or slice_key is None:
        _fail("invalid row key")
    return view_id, slice_key


def _joined_id(key: tuple[str, str]) -> str:
    joined_id = f"{key[0]}|{key[1]}"
    if len(joined_id) > MAX_JOINED_ID_LENGTH:
        _fail("joined row key exceeds limit")
    return joined_id


def _validate_row(row: object, expected_generation: str) -> tuple[str, str]:
    if not isinstance(row, Mapping) or set(row) != ROW_FIELDS:
        _fail("invalid row shape")

    key = _row_key(row)
    if row["country_code"] != "SG" or row["snapshot_id"] != expected_generation:
        _fail("snapshot identity mismatch")
    _joined_id(key)

    scope_values: dict[str, str | None] = {}
    for field in ("sector", "role_family", "capability_key"):
        value = row[field]
        if value is not None and _clean_text(value) is None:
            _fail("invalid scope field")
        scope_values[field] = _clean_text(value) if value is not None else None

    posting_count = row["posting_count"]
    if posting_count is not None and (
        isinstance(posting_count, bool)
        or not isinstance(posting_count, int)
        or posting_count < 0
        or posting_count > MAX_SIGNED_INTEGER
    ):
        _fail("invalid posting count")

    if key[1].startswith(CAPABILITY_SLICE_PREFIX):
        sector = scope_values["sector"]
        role_family = scope_values["role_family"]
        capability_key = scope_values["capability_key"]
        if (
            key[0] != "market"
            or sector is None
            or role_family is None
            or capability_key is None
            or isinstance(posting_count, bool)
            or not isinstance(posting_count, int)
            or posting_count < 5
            or row["payload"] is not None
        ):
            _fail("invalid capability cell")
        canonical_key = canonical_capability_slice_key(
            country_code="SG",
            capability_key=capability_key,
            sector=sector,
            role_family=role_family,
        )
        if key[1] != canonical_key:
            _fail("non-canonical capability key")
    else:
        if key not in LEGACY_PAIRS:
            _fail("unknown legacy key")
        if any(
            row[field] is not None
            for field in ("sector", "role_family", "capability_key", "posting_count")
        ):
            _fail("invalid legacy scope")
        payload = row["payload"]
        if not isinstance(payload, list) or any(not isinstance(item, Mapping) for item in payload):
            _fail("invalid legacy payload")

    return key


def _validate_column_ids(column_ids: Mapping[str, str]) -> None:
    if not isinstance(column_ids, Mapping) or set(column_ids) != ROW_FIELDS:
        _fail("invalid column ID mapping")
    seen: set[str] = set()
    for column_id in column_ids.values():
        if not isinstance(column_id, str):
            _fail("invalid column ID mapping")
        try:
            canonical_id = str(UUID(column_id))
        except (ValueError, AttributeError):
            _fail("invalid column ID mapping")
        if canonical_id != column_id or column_id in seen:
            _fail("invalid column ID mapping")
        seen.add(column_id)


def _importer_cell(value: object, column_type: str) -> object | None:
    """Mirror import_dashboard_tables.cell for this v2 schema's column types."""
    if value is None:
        return None
    try:
        if column_type == "integer":
            return int(value)
        if isinstance(value, (dict, list)):
            value = json.dumps(value, default=str, ensure_ascii=False)
        return str(value).replace("\x00", "")
    except Exception:
        _fail("cell serialization failed")


def _record_size(row: Row, column_ids: Mapping[str, str]) -> int:
    values: dict[str, object] = {}
    for field in ROW_ORDER:
        value = row[field]
        cell = _importer_cell(value, IMPORTER_COLUMN_TYPES[field])
        if field in IDENTITY_FIELDS and value is not None and cell != value:
            _fail("lossy identity conversion")
        if cell is not None:
            values[column_ids[field]] = cell
    try:
        encoded = json.dumps(values, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    except Exception:
        _fail("record serialization failed")
    return len(encoded)


def validate_snapshot(
    rows: Sequence[Row],
    *,
    expected_generation: str,
    expected_keys: Iterable[tuple[str, str]],
    column_ids: Mapping[str, str],
    snapshot_row_count: int,
    max_aggregate_rows: int,
    max_table_rows: int,
    importer_estimated_generation: str,
    importer_estimated_row_count: int,
    importer_estimated_bytes: int,
    prior_planned_bytes: int,
    storage_budget_bytes: int,
    configured_record_limit_bytes: int | None = None,
) -> dict[str, int]:
    """Validate one bounded snapshot and return byte totals without authorizing writes.

    The supplied importer estimate must identify this same snapshot by generation and
    row count. The return separates normalized UUID-keyed record bytes from the
    importer's estimate; that estimate includes importer-side source serialization.
    Row, estimate and budget inputs are offline planning evidence, not server quota
    checks or permission to import. Errors never echo data.
    """
    if not _valid_snapshot_id(expected_generation):
        _fail("invalid expected generation")
    if isinstance(rows, (str, bytes, bytearray)) or not isinstance(rows, Sequence):
        _fail("rows must be a bounded sequence")
    if not rows or len(rows) > MAX_ROWS:
        _fail("row count outside limit")
    if (
        not _is_int(snapshot_row_count, minimum=1)
        or snapshot_row_count != len(rows)
        or not _is_int(max_aggregate_rows, minimum=1)
        or not _is_int(max_table_rows, minimum=1)
        or snapshot_row_count > max_aggregate_rows
        or snapshot_row_count > max_table_rows
    ):
        _fail("invalid snapshot row limits")
    if (
        not _valid_snapshot_id(importer_estimated_generation)
        or importer_estimated_generation != expected_generation
        or not _is_int(importer_estimated_row_count, minimum=1)
        or importer_estimated_row_count != snapshot_row_count
    ):
        _fail("importer estimate snapshot mismatch")
    if (
        not _is_int(importer_estimated_bytes, minimum=1)
        or importer_estimated_bytes > MAX_SIGNED_INTEGER
        or not _is_int(prior_planned_bytes, minimum=0)
        or not _is_int(storage_budget_bytes, minimum=1)
    ):
        _fail("invalid storage estimate or limit")
    planned_total_bytes = prior_planned_bytes + importer_estimated_bytes
    if planned_total_bytes > storage_budget_bytes:
        _fail("estimated storage budget exceeded")
    if configured_record_limit_bytes is not None and (
        isinstance(configured_record_limit_bytes, bool)
        or not isinstance(configured_record_limit_bytes, int)
        or configured_record_limit_bytes <= 0
    ):
        _fail("invalid record size limit")
    record_limit = min(MAX_RECORD_BYTES, configured_record_limit_bytes or MAX_RECORD_BYTES)
    _validate_column_ids(column_ids)

    if isinstance(expected_keys, (str, bytes, bytearray)):
        _fail("invalid expected key set")
    try:
        planned_iter = iter(expected_keys)
    except TypeError:
        _fail("invalid expected key set")

    expected: set[tuple[str, str]] = set()
    expected_joined_ids: set[str] = set()
    consumed = 0
    while True:
        try:
            key = next(planned_iter)
        except StopIteration:
            break
        except Exception:
            _fail("could not read expected key set")
        consumed += 1
        if consumed > MAX_ROWS:
            _fail("expected key count outside limit")
        if (
            not isinstance(key, tuple)
            or len(key) != 2
            or _clean_text(key[0]) is None
            or _clean_text(key[1]) is None
        ):
            _fail("invalid expected key")
        if key in expected:
            _fail("duplicate expected key")
        if not key[1].startswith(CAPABILITY_SLICE_PREFIX) and key not in LEGACY_PAIRS:
            _fail("unknown expected legacy key")
        joined_id = _joined_id(key)
        if joined_id in expected_joined_ids:
            _fail("duplicate expected joined ID")
        expected.add(key)
        expected_joined_ids.add(joined_id)

    if not LEGACY_PAIRS.issubset(expected):
        _fail("mandatory legacy keys missing")
    if len(expected) > MAX_ROWS:
        _fail("expected key count outside limit")

    actual: set[tuple[str, str]] = set()
    actual_joined_ids: set[str] = set()
    normalized_record_bytes = 0
    for row in rows:
        key = _validate_row(row, expected_generation)
        if key in actual:
            _fail("duplicate row key")
        joined_id = _joined_id(key)
        if joined_id in actual_joined_ids:
            _fail("duplicate joined row ID")
        actual.add(key)
        actual_joined_ids.add(joined_id)
        record_bytes = _record_size(row, column_ids)
        if record_bytes > record_limit:
            _fail("record exceeds size limit")
        normalized_record_bytes += record_bytes

    if actual != expected:
        _fail("candidate key set differs from plan")

    return {
        "normalized_record_bytes": normalized_record_bytes,
        "importer_estimated_bytes": importer_estimated_bytes,
        "planned_total_bytes": planned_total_bytes,
    }
