"""Offline preflight for a complete, single-generation Singapore market snapshot.

The caller must supply expected keys from an independent manifest or plan, never
from the candidate rows. This module validates only; it does not read data,
write tables, or connect to the importer.
"""

import hashlib
import json
import math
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
CAPABILITY_PLAN_VERSION = 1
CONTENT_SUMMARY_VERSION = 1
CAPABILITY_PLAN_FIELDS = frozenset({"schema_version", "generation", "entries"})
CAPABILITY_PLAN_ENTRY_FIELDS = frozenset({"view_id", "slice_key", "posting_count"})
CAPABILITY_STAGED_FINAL_FIELDS = frozenset(
    {"capability_key", "country_code", "sector", "role_family", "posting_count"}
)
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


def build_capability_plan(
    capability_staged_final_rows: Sequence[Mapping[str, object]],
    *,
    generation: str,
) -> dict[str, object]:
    """Build a deterministic v1 plan from final, already-suppressed SQL rows only.

    Supply only the exact five columns projected by capability_staged_final.
    Country-level rows and candidate/pre-suppression results are not valid inputs;
    this offline shape check cannot establish SQL lineage, so the caller must preserve
    that source boundary. An empty final result is valid when suppression removes all
    cells. No candidate snapshot rows or legacy totals belong in this plan.
    """
    if not _valid_snapshot_id(generation):
        _fail("invalid capability plan generation")
    if (
        isinstance(capability_staged_final_rows, (str, bytes, bytearray))
        or not isinstance(capability_staged_final_rows, Sequence)
        or len(capability_staged_final_rows) > MAX_ROWS
    ):
        _fail("invalid staged capability rows")

    entries_by_key: dict[tuple[str, str], dict[str, object]] = {}
    joined_ids: set[str] = set()
    for row in capability_staged_final_rows:
        if not isinstance(row, Mapping) or set(row) != CAPABILITY_STAGED_FINAL_FIELDS:
            _fail("invalid staged capability row")
        country_code = _clean_text(row.get("country_code"))
        capability_key = _clean_text(row.get("capability_key"))
        sector = _clean_text(row.get("sector"))
        role_family = _clean_text(row.get("role_family"))
        posting_count = row.get("posting_count")
        if (
            country_code != "SG"
            or capability_key is None
            or sector is None
            or role_family is None
            or not _is_int(posting_count, minimum=5)
            or posting_count > MAX_SIGNED_INTEGER
        ):
            _fail("invalid staged capability row")
        slice_key = canonical_capability_slice_key(
            country_code=country_code,
            capability_key=capability_key,
            sector=sector,
            role_family=role_family,
        )
        key = ("market", slice_key)
        if key in entries_by_key:
            _fail("duplicate staged capability key")
        joined_id = _joined_id(key)
        if joined_id in joined_ids:
            _fail("duplicate staged capability joined ID")
        entries_by_key[key] = {
            "view_id": key[0],
            "slice_key": key[1],
            "posting_count": posting_count,
        }
        joined_ids.add(joined_id)

    entries = [entries_by_key[key] for key in sorted(entries_by_key)]
    return {"schema_version": CAPABILITY_PLAN_VERSION, "generation": generation, "entries": entries}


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


def _validate_capability_plan(
    plan: object,
    *,
    expected_generation: str,
    expected_capability_keys: set[tuple[str, str]],
) -> dict[tuple[str, str], int]:
    """Validate independent, versioned expected capability key/count entries."""
    if not isinstance(plan, Mapping) or set(plan) != CAPABILITY_PLAN_FIELDS:
        _fail("invalid capability plan")
    if (
        type(plan.get("schema_version")) is not int
        or plan["schema_version"] != CAPABILITY_PLAN_VERSION
        or not _valid_snapshot_id(plan.get("generation"))
        or plan["generation"] != expected_generation
    ):
        _fail("capability plan generation mismatch")

    entries = plan.get("entries")
    if (
        isinstance(entries, (str, bytes, bytearray))
        or not isinstance(entries, Sequence)
        or len(entries) > MAX_ROWS
    ):
        _fail("invalid capability plan entries")

    counts: dict[tuple[str, str], int] = {}
    joined_ids: set[str] = set()
    for entry in entries:
        if not isinstance(entry, Mapping) or set(entry) != CAPABILITY_PLAN_ENTRY_FIELDS:
            _fail("invalid capability plan entry")
        view_id = _clean_text(entry.get("view_id"))
        slice_key = _clean_text(entry.get("slice_key"))
        posting_count = entry.get("posting_count")
        if (
            view_id != "market"
            or slice_key is None
            or not slice_key.startswith(CAPABILITY_SLICE_PREFIX)
            or not _is_int(posting_count, minimum=5)
            or posting_count > MAX_SIGNED_INTEGER
        ):
            _fail("invalid capability plan entry")
        key = (view_id, slice_key)
        if key in counts:
            _fail("duplicate capability plan key")
        joined_id = _joined_id(key)
        if joined_id in joined_ids:
            _fail("duplicate capability plan joined ID")
        counts[key] = posting_count
        joined_ids.add(joined_id)

    if set(counts) != expected_capability_keys:
        _fail("capability plan keys differ from expected keys")
    return counts


def _capability_plan_sha256(
    generation: str,
    validated_counts: Mapping[tuple[str, str], int],
) -> str:
    """Hash canonical UTF-8 JSON for the validated v1 plan, including empty plans."""
    entries = [
        {"view_id": view_id, "slice_key": slice_key, "posting_count": count}
        for (view_id, slice_key), count in sorted(validated_counts.items())
    ]
    canonical_plan = {
        "schema_version": CAPABILITY_PLAN_VERSION,
        "generation": generation,
        "entries": entries,
    }
    try:
        encoded = json.dumps(
            canonical_plan, separators=(",", ":"), ensure_ascii=False
        ).encode("utf-8")
    except Exception:
        _fail("capability plan serialization failed")
    return hashlib.sha256(encoded).hexdigest()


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



def _trusted_table_read_column_ids(
    table_read: object, *, expected_table_id: UUID
) -> tuple[int, dict[str, str]]:
    """Resolve active importer IDs and schema version from one TableRead JSON."""
    if not isinstance(table_read, Mapping):
        _fail("invalid trusted table read")
    try:
        table = dict(table_read)
    except Exception:
        _fail("invalid trusted table read")

    table_id = table.get("id")
    if type(table_id) is not str:
        _fail("invalid trusted table identity")
    try:
        parsed_table_id = UUID(table_id)
    except (ValueError, TypeError, AttributeError):
        _fail("invalid trusted table identity")
    if str(parsed_table_id) != table_id or parsed_table_id != expected_table_id:
        _fail("trusted table identity mismatch")

    schema_version = table.get("schema_version")
    if type(schema_version) is not int or schema_version <= 0:
        _fail("invalid trusted table schema version")
    if "archived_at" not in table or table["archived_at"] is not None:
        _fail("trusted table is not live")

    raw_columns = table.get("columns")
    if not isinstance(raw_columns, list):
        _fail("invalid trusted table columns")

    required_labels = set(ROW_ORDER)
    by_label: dict[str, tuple[str, str]] = {}
    seen_ids: set[str] = set()
    valid_types = frozenset({
        "text", "long_text", "rich_text", "email", "url", "phone", "number",
        "integer", "rating", "boolean", "date", "datetime", "single_select",
        "multi_select", "user", "multi_user", "agent", "multi_agent", "link",
        "lookup", "rollup", "formula",
    })
    for raw_column in raw_columns:
        if not isinstance(raw_column, Mapping):
            _fail("invalid trusted table column")
        try:
            column = dict(raw_column)
        except Exception:
            _fail("invalid trusted table column")
        column_id = column.get("id")
        label = column.get("label")
        column_type = column.get("type")
        archived = column.get("archived", False)
        if (
            type(column_id) is not str
            or type(label) is not str
            or not label
            or label != label.strip()
            or len(label) > 64
            or "\x00" in label
            or type(column_type) is not str
            or column_type not in valid_types
            or type(archived) is not bool
        ):
            _fail("invalid trusted table column")
        try:
            parsed_column_id = UUID(column_id)
        except (ValueError, TypeError, AttributeError):
            _fail("invalid trusted table column")
        if str(parsed_column_id) != column_id or column_id in seen_ids:
            _fail("duplicate or invalid trusted table column ID")
        seen_ids.add(column_id)
        if archived or label not in required_labels:
            continue
        if label in by_label:
            _fail("ambiguous trusted table column label")
        by_label[label] = (column_id, column_type)

    if set(by_label) != required_labels:
        _fail("trusted table importer columns are incomplete")
    resolved = {field: by_label[field][0] for field in ROW_ORDER}
    for field in ROW_ORDER:
        if by_label[field][1] != IMPORTER_COLUMN_TYPES[field]:
            _fail("trusted table importer column type mismatch")
    return schema_version, resolved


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


def _normalized_cells(row: Row, column_ids: Mapping[str, str]) -> dict[str, object]:
    """Return the exact non-null UUID-keyed cell mapping sent by the importer."""
    values: dict[str, object] = {}
    for field in ROW_ORDER:
        value = row[field]
        cell = _importer_cell(value, IMPORTER_COLUMN_TYPES[field])
        if field in IDENTITY_FIELDS and value is not None and cell != value:
            _fail("lossy identity conversion")
        if cell is not None:
            values[column_ids[field]] = cell
    return values


def _record_size_from_cells(values: Mapping[str, object]) -> int:
    try:
        encoded = json.dumps(values, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    except Exception:
        _fail("record serialization failed")
    return len(encoded)


def _record_size(row: Row, column_ids: Mapping[str, str]) -> int:
    return _record_size_from_cells(_normalized_cells(row, frozen_column_ids))


def _canonical_content_value(value: object) -> object:
    """Accept only finite JSON values with string object keys and no NUL text."""
    if value is None or type(value) in (bool, int):
        return value
    if isinstance(value, str):
        if "\x00" in value:
            _fail("content summary contains unsupported JSON")
        return value
    if type(value) is float:
        if not math.isfinite(value):
            _fail("content summary contains unsupported JSON")
        return value
    if isinstance(value, Mapping):
        normalized: dict[str, object] = {}
        for key, item in value.items():
            if not isinstance(key, str) or "\x00" in key:
                _fail("content summary contains unsupported JSON")
            normalized[key] = _canonical_content_value(item)
        return normalized
    if isinstance(value, list):
        return [_canonical_content_value(item) for item in value]
    _fail("content summary contains unsupported JSON")


def _canonical_content_bytes(value: object) -> bytes:
    """Encode supported JSON deterministically without exposing serialization errors."""
    try:
        normalized = _canonical_content_value(value)
        return json.dumps(
            normalized,
            separators=(",", ":"),
            ensure_ascii=False,
            sort_keys=True,
            allow_nan=False,
        ).encode("utf-8")
    except Exception:
        _fail("content summary serialization failed")


def _content_row_sha256(
    logical_external_id: str,
    payload: object,
    normalized_cells: Mapping[str, object],
) -> str:
    row_content = {
        "logical_external_id": logical_external_id,
        "payload": payload,
        "values": normalized_cells,
    }
    return hashlib.sha256(_canonical_content_bytes(row_content)).hexdigest()


def _content_summary(
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    column_ids: Mapping[str, str],
    logical_id_hashes: Sequence[tuple[str, str]],
) -> dict[str, object]:
    """Return metadata plus only row hashes, ordered by logical external ID."""
    body: dict[str, object] = {
        "schema_version": CONTENT_SUMMARY_VERSION,
        "organization_id": str(organization_id),
        "virtual_table_id": str(virtual_table_id),
        "generation": generation,
        "column_ids": {field: column_ids[field] for field in sorted(ROW_FIELDS)},
        "row_hashes": [
            row_hash for _, row_hash in sorted(logical_id_hashes, key=lambda pair: pair[0])
        ],
    }
    return {
        **body,
        "sha256": hashlib.sha256(_canonical_content_bytes(body)).hexdigest(),
    }


def validate_snapshot(
    rows: Sequence[Row],
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    expected_generation: str,
    expected_keys: Iterable[tuple[str, str]],
    capability_plan: Mapping[str, object],
    column_ids: Mapping[str, str],
    table_read: Mapping[str, object],
    snapshot_row_count: int,
    max_aggregate_rows: int,
    max_table_rows: int,
    importer_estimated_generation: str,
    importer_estimated_row_count: int,
    importer_estimated_bytes: int,
    prior_planned_bytes: int,
    storage_budget_bytes: int,
    configured_record_limit_bytes: int | None = None,
) -> dict[str, object]:
    """Validate one bounded snapshot and return byte totals without authorizing writes.

    The independent capability plan is v1 with the same generation ID and
    bounded view_id, slice_key and posting_count entries. After exact validation,
    its canonical bytes are compact UTF-8 JSON (ensure_ascii=False, separators
    (",", ":"), fields ordered schema_version, generation, entries; entries sorted
    by view_id then slice_key). The SHA-256 covers that version, generation and all
    validated key/count pairs, including an empty entries array. Counts are compared
    with candidate rows; the plan must never be derived from those rows. The importer
    estimate must identify this snapshot by generation and row count. Returned byte
    totals separate normalized UUID-keyed record bytes from the importer's estimate.
    The separate content_summary v1 binds organization, table, generation and the
    complete column-ID map. It hashes each row's logical ID, explicit payload
    (including null) and importer-normalized UUID-keyed cells, then returns only
    per-row hashes ordered by logical ID. Row and summary hashes use canonical
    UTF-8 JSON with sorted object keys, compact outer separators and ensure_ascii=False;
    structured text cells retain the importer's default JSON spacing. Unsupported or
    non-finite payload JSON is rejected with a fixed error. The original v1
    validation_manifest is unchanged. Inputs are offline planning evidence, not
    server quota checks or import approval. Errors never echo data.
    """
    # Freeze the expected ID map once and use the copy for every check and result.
    if not isinstance(column_ids, Mapping):
        _fail("invalid column ID mapping")
    try:
        frozen_column_ids = dict(column_ids)
    except Exception:
        _fail("invalid column ID mapping")
    _validate_column_ids(frozen_column_ids)
    if not isinstance(virtual_table_id, UUID):
        _fail("invalid expected table ID")
    table_schema_version, table_column_ids = _trusted_table_read_column_ids(
        table_read, expected_table_id=virtual_table_id
    )
    if frozen_column_ids != table_column_ids:
        _fail("trusted table column IDs differ from supplied map")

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
    expected_capability_keys = {
        key for key in expected if key[1].startswith(CAPABILITY_SLICE_PREFIX)
    }
    planned_capability_counts = _validate_capability_plan(
        capability_plan,
        expected_generation=expected_generation,
        expected_capability_keys=expected_capability_keys,
    )

    actual: set[tuple[str, str]] = set()
    actual_joined_ids: set[str] = set()
    actual_capability_counts: dict[tuple[str, str], int] = {}
    logical_id_hashes: list[tuple[str, str]] = []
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
        if key in expected_capability_keys:
            actual_capability_counts[key] = row["posting_count"]
        normalized_cells = _normalized_cells(row, frozen_column_ids)
        record_bytes = _record_size_from_cells(normalized_cells)
        if record_bytes > record_limit:
            _fail("record exceeds size limit")
        normalized_record_bytes += record_bytes
        logical_id_hashes.append(
            (joined_id, _content_row_sha256(joined_id, row["payload"], normalized_cells))
        )

    if actual != expected:
        _fail("candidate key set differs from plan")
    if actual_capability_counts != planned_capability_counts:
        _fail("capability plan counts differ from candidate rows")

    if not isinstance(organization_id, UUID) or not isinstance(
        virtual_table_id, UUID
    ):
        _fail("invalid expected organization or table ID")
    capability_plan_sha256 = _capability_plan_sha256(
        expected_generation, planned_capability_counts
    )
    validation_manifest: dict[str, object] = {
        "schema_version": CAPABILITY_PLAN_VERSION,
        "organization_id": str(organization_id),
        "virtual_table_id": str(virtual_table_id),
        "generation": expected_generation,
        "total_row_count": snapshot_row_count,
        "capability_plan_sha256": capability_plan_sha256,
        "capability_plan_entry_count": len(planned_capability_counts),
    }
    content_summary = _content_summary(
        organization_id=organization_id,
        virtual_table_id=virtual_table_id,
        generation=expected_generation,
        column_ids=frozen_column_ids,
        logical_id_hashes=logical_id_hashes,
    )

    return {
        "normalized_record_bytes": normalized_record_bytes,
        "importer_estimated_bytes": importer_estimated_bytes,
        "planned_total_bytes": planned_total_bytes,
        "capability_plan_sha256": capability_plan_sha256,
        "capability_plan_entry_count": len(planned_capability_counts),
        "validation_manifest": validation_manifest,
        "content_summary": content_summary,
        "table_schema_version": table_schema_version,
    }
