"""Offline preflight for a complete, single-generation Singapore market snapshot.

The caller must supply expected keys from an independent manifest or plan, never
from the candidate rows. This module validates only; it does not read data,
write tables, or connect to the importer.
"""

from collections.abc import Iterable, Mapping, Sequence
from typing import TypeAlias


Row: TypeAlias = Mapping[str, object]
MAX_ROWS = 1_000
MAX_JOINED_ID_LENGTH = 255
CAPABILITY_SLICE_PREFIX = "capability_v2:"
ROW_FIELDS = frozenset(
    {
        "view_id",
        "slice_key",
        "country_code",
        "payload",
        "sector",
        "role_family",
        "capability_key",
        "posting_count",
        "snapshot_id",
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


class SnapshotPreflightError(ValueError):
    """Raised when a candidate snapshot is incomplete or malformed."""


def _fail(reason: str) -> None:
    """Raise a safe error that never includes row values or identifiers."""
    raise SnapshotPreflightError(f"snapshot preflight failed: {reason}") from None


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


def validate_snapshot(
    rows: Sequence[Row],
    *,
    expected_generation: str,
    expected_keys: Iterable[tuple[str, str]],
) -> None:
    """Reject a snapshot not matching one complete, independently planned generation.

    Plan iteration is capped at 1,001 keys so oversized or unbounded inputs cannot
    be materialized. Errors contain only a generic reason, never row data.
    """
    if _clean_text(expected_generation) is None:
        _fail("invalid expected generation")
    if isinstance(rows, (str, bytes, bytearray)) or not isinstance(rows, Sequence):
        _fail("rows must be a bounded sequence")
    if not rows or len(rows) > MAX_ROWS:
        _fail("row count outside limit")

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
    for row in rows:
        key = _validate_row(row, expected_generation)
        if key in actual:
            _fail("duplicate row key")
        joined_id = _joined_id(key)
        if joined_id in actual_joined_ids:
            _fail("duplicate joined row ID")
        actual.add(key)
        actual_joined_ids.add(joined_id)

    if actual != expected:
        _fail("candidate key set differs from plan")
