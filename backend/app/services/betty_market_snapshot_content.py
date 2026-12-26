"""Pure verification of stored Betty market snapshot contents.

This checks immutable content against an independently trusted offline summary.
It performs no database access. Callers must first verify the stored identity/key
manifest and provide the complete projection from one transactionally consistent
generation read.
"""

import hashlib
import json
import math
import re
from collections.abc import Mapping, Sequence
from typing import TypeAlias
from uuid import UUID


Row: TypeAlias = Mapping[str, object]
MAX_ROWS = 1_000
MAX_RECORD_BYTES = 1_000_000
MAX_SIGNED_INTEGER = 2_147_483_647
CONTENT_SUMMARY_VERSION = 1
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
    {
        "view_id",
        "slice_key",
        "country_code",
        "sector",
        "role_family",
        "capability_key",
        "snapshot_id",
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
        "payload",
        "values",
    }
)
SUMMARY_FIELDS = frozenset(
    {
        "schema_version",
        "organization_id",
        "virtual_table_id",
        "generation",
        "column_ids",
        "row_hashes",
        "sha256",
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


class SnapshotContentError(ValueError):
    """Raised when stored content differs from its trusted summary."""


def _fail(reason: str) -> None:
    """Raise a fixed error without including stored values or identifiers."""
    raise SnapshotContentError(f"stored snapshot content verification failed: {reason}") from None


def _freeze_json(value: object) -> object:
    """Copy supported JSON-shaped inputs before validation can yield to a caller."""
    if value is None or type(value) in (bool, int):
        return value
    if isinstance(value, UUID):
        return value
    if isinstance(value, str):
        if "\x00" in value:
            _fail("unsupported JSON value")
        return value
    if type(value) is float:
        if not math.isfinite(value):
            _fail("unsupported JSON value")
        return value
    if isinstance(value, Mapping):
        frozen: dict[str, object] = {}
        try:
            items = list(value.items())
        except Exception:
            _fail("invalid mapping")
        for key, item in items:
            if not isinstance(key, str) or "\x00" in key:
                _fail("invalid mapping")
            frozen[key] = _freeze_json(item)
        return frozen
    if isinstance(value, (list, tuple)):
        try:
            return [_freeze_json(item) for item in value]
        except SnapshotContentError:
            raise
        except Exception:
            _fail("invalid sequence")
    _fail("unsupported JSON value")


def _canonical_json_bytes(value: object) -> bytes:
    try:
        frozen = _freeze_json(value)
        return json.dumps(
            frozen,
            separators=(",", ":"),
            ensure_ascii=False,
            sort_keys=True,
            allow_nan=False,
        ).encode("utf-8")
    except SnapshotContentError:
        raise
    except Exception:
        _fail("canonical serialization failed")


def _clean_text(value: object) -> str | None:
    if isinstance(value, str) and value and value == value.strip():
        return value
    return None


def _valid_snapshot_id(value: object) -> bool:
    return isinstance(value, str) and SNAPSHOT_ID_PATTERN.fullmatch(value) is not None


def _column_mapping(value: object, *, expected: Mapping[str, str]) -> dict[str, str]:
    if not isinstance(value, Mapping):
        _fail("invalid column mapping")
    try:
        copied = dict(value)
    except Exception:
        _fail("invalid column mapping")
    if set(copied) != ROW_FIELDS or copied != dict(expected):
        _fail("column mapping mismatch")
    seen: set[str] = set()
    normalized: dict[str, str] = {}
    for field, column_id in copied.items():
        if not isinstance(column_id, str):
            _fail("invalid column mapping")
        try:
            parsed = UUID(column_id)
        except (ValueError, AttributeError, TypeError):
            _fail("invalid column mapping")
        if str(parsed) != column_id or column_id in seen:
            _fail("invalid column mapping")
        seen.add(column_id)
        normalized[field] = column_id
    return normalized


def _importer_cell(value: object, column_type: str) -> object | None:
    """Mirror the importer's cell conversion for the fixed snapshot schema."""
    if value is None:
        return None
    try:
        if column_type == "integer":
            if isinstance(value, bool):
                _fail("invalid integer cell")
            return int(value)
        if isinstance(value, (dict, list)):
            value = json.dumps(value, default=str, ensure_ascii=False)
        return str(value).replace("\x00", "")
    except SnapshotContentError:
        raise
    except Exception:
        _fail("cell serialization failed")


def _json_string_size_utf8(value: str, ceiling: int) -> int:
    """Return compact JSON string bytes, stopping once the ceiling is exceeded."""
    size = 2
    for character in value:
        codepoint = ord(character)
        if character in {'"', "\\"} or codepoint in {0x08, 0x09, 0x0A, 0x0C, 0x0D}:
            size += 2
        elif codepoint < 0x20:
            size += 6
        else:
            try:
                size += len(character.encode("utf-8"))
            except UnicodeEncodeError:
                _fail("invalid UTF-8 value cell")
        if size > ceiling:
            return size
    return size


def _compact_values_size(values: object, ceiling: int) -> int:
    """Measure the importer's compact UTF-8 values object without building JSON."""
    if not isinstance(values, Mapping) or len(values) > len(ROW_FIELDS):
        _fail("invalid stored value cells")
    size = 2
    try:
        items = list(values.items())
    except Exception:
        _fail("invalid stored value cells")
    for index, (key, value) in enumerate(items):
        if not isinstance(key, str):
            _fail("invalid stored value cells")
        if index:
            size += 1
        size += _json_string_size_utf8(key, ceiling - size)
        size += 1
        if isinstance(value, str):
            size += _json_string_size_utf8(value, ceiling - size)
        elif type(value) is int:
            if not 5 <= value <= MAX_SIGNED_INTEGER:
                _fail("invalid integer cell")
            size += len(str(value))
        else:
            _fail("invalid stored value cells")
        if size > ceiling:
            return size
    return size


def _normalized_non_payload_cells(
    row: Mapping[str, object], column_ids: Mapping[str, str]
) -> dict[str, object]:
    cells: dict[str, object] = {}
    for field in ROW_ORDER:
        if field == "payload":
            continue
        original = row[field]
        cell = _importer_cell(original, IMPORTER_COLUMN_TYPES[field])
        if field in IDENTITY_FIELDS and original is not None and cell != original:
            _fail("lossy identity conversion")
        if cell is not None:
            cells[column_ids[field]] = cell
    return cells


def _validate_row(
    row: object,
    *,
    organization_id: UUID,
    virtual_table_id: UUID,
    generation: str,
    column_ids: Mapping[str, str],
) -> tuple[str, str]:
    if not isinstance(row, Mapping) or set(row) != STORED_ROW_FIELDS:
        _fail("invalid stored row shape")
    if (
        row.get("organization_id") != organization_id
        or row.get("virtual_table_id") != virtual_table_id
        or row.get("snapshot_id") != generation
        or type(row.get("schema_version")) is not int
        or row["schema_version"] != 2
    ):
        _fail("stored row identity mismatch")

    view_id = _clean_text(row.get("view_id"))
    slice_key = _clean_text(row.get("slice_key"))
    logical_id = row.get("logical_external_id")
    if (
        view_id is None
        or slice_key is None
        or not isinstance(logical_id, str)
        or logical_id != f"{view_id}|{slice_key}"
        or len(logical_id) > 255
    ):
        _fail("invalid stored logical identity")
    if row.get("country_code") != "SG":
        _fail("invalid stored country")

    sector = row.get("sector")
    role_family = row.get("role_family")
    capability_key = row.get("capability_key")
    posting_count = row.get("posting_count")
    payload = row.get("payload")
    if slice_key.startswith(CAPABILITY_SLICE_PREFIX):
        if (
            view_id != "market"
            or _clean_text(sector) is None
            or _clean_text(role_family) is None
            or _clean_text(capability_key) is None
            or type(posting_count) is not int
            or not 5 <= posting_count <= MAX_SIGNED_INTEGER
            or payload is not None
        ):
            _fail("invalid capability content row")
        expected_key = CAPABILITY_SLICE_PREFIX + "".join(
            f"{len(part)}:{part}"
            for part in ("SG", capability_key, sector, role_family)
        )
        if slice_key != expected_key:
            _fail("non-canonical capability key")
    else:
        if (view_id, slice_key) not in LEGACY_PAIRS:
            _fail("unknown legacy content key")
        if any(
            row.get(field) is not None
            for field in ("sector", "role_family", "capability_key", "posting_count")
        ):
            _fail("invalid legacy content scope")
        if not isinstance(payload, list) or any(not isinstance(item, Mapping) for item in payload):
            _fail("invalid legacy payload")

    stored_values = row.get("values")
    if not isinstance(stored_values, Mapping):
        _fail("invalid stored value cells")
    expected_cells = _normalized_non_payload_cells(row, column_ids)
    payload_column_id = column_ids["payload"]
    if payload is not None:
        payload_cell = stored_values.get(payload_column_id)
        if not isinstance(payload_cell, str):
            _fail("invalid stored payload cell")
        try:
            if json.loads(payload_cell) != payload:
                _fail("stored payload cell mismatch")
        except SnapshotContentError:
            raise
        except Exception:
            _fail("stored payload cell mismatch")
        expected_cells[payload_column_id] = payload_cell
    try:
        frozen_values = dict(stored_values)
    except Exception:
        _fail("invalid stored value cells")
    if frozen_values != expected_cells:
        _fail("stored value cells differ from row content")
    row_content = {
        "logical_external_id": logical_id,
        "payload": payload,
        "values": frozen_values,
    }
    row_hash = hashlib.sha256(_canonical_json_bytes(row_content)).hexdigest()
    return logical_id, row_hash


def _prepare_content_verifier(
    *,
    expected_organization_id: UUID,
    expected_virtual_table_id: UUID,
    expected_generation: str,
    expected_total_row_count: int,
    trusted_content_summary: Mapping[str, object],
    expected_column_ids: Mapping[str, str],
    configured_record_limit_bytes: int | None,
) -> tuple[UUID, UUID, str, int, dict[str, str], list[str], int]:
    """Freeze and validate bounded trusted evidence before rows are consumed."""
    if not isinstance(expected_organization_id, UUID) or not isinstance(
        expected_virtual_table_id, UUID
    ):
        _fail("invalid expected identity")
    if not _valid_snapshot_id(expected_generation):
        _fail("invalid expected generation")
    if (
        type(expected_total_row_count) is not int
        or not len(LEGACY_PAIRS) <= expected_total_row_count <= MAX_ROWS
    ):
        _fail("invalid expected total")
    if configured_record_limit_bytes is not None and (
        type(configured_record_limit_bytes) is not int
        or configured_record_limit_bytes <= 0
    ):
        _fail("invalid record size limit")
    record_limit = min(
        MAX_RECORD_BYTES,
        configured_record_limit_bytes or MAX_RECORD_BYTES,
    )
    if (
        not isinstance(trusted_content_summary, Mapping)
        or len(trusted_content_summary) != len(SUMMARY_FIELDS)
        or not isinstance(expected_column_ids, Mapping)
        or len(expected_column_ids) != len(ROW_FIELDS)
    ):
        _fail("invalid trusted content inputs")
    raw_hashes = trusted_content_summary.get("row_hashes")
    if (
        isinstance(raw_hashes, (str, bytes, bytearray))
        or not isinstance(raw_hashes, Sequence)
        or len(raw_hashes) != expected_total_row_count
        or len(raw_hashes) > MAX_ROWS
    ):
        _fail("invalid trusted summary digest")

    frozen_summary = _freeze_json(trusted_content_summary)
    frozen_expected_columns = _freeze_json(expected_column_ids)
    if (
        not isinstance(frozen_summary, dict)
        or set(frozen_summary) != SUMMARY_FIELDS
        or not isinstance(frozen_expected_columns, dict)
    ):
        _fail("invalid trusted content inputs")
    columns = _column_mapping(
        frozen_expected_columns, expected=frozen_expected_columns
    )
    summary_columns = _column_mapping(
        frozen_summary.get("column_ids"), expected=columns
    )
    if (
        type(frozen_summary.get("schema_version")) is not int
        or frozen_summary["schema_version"] != CONTENT_SUMMARY_VERSION
        or frozen_summary.get("organization_id") != str(expected_organization_id)
        or frozen_summary.get("virtual_table_id") != str(expected_virtual_table_id)
        or frozen_summary.get("generation") != expected_generation
        or summary_columns != columns
    ):
        _fail("trusted summary identity mismatch")

    summary_hash = frozen_summary.get("sha256")
    row_hashes = frozen_summary.get("row_hashes")
    if (
        not isinstance(summary_hash, str)
        or re.fullmatch(r"[0-9a-f]{64}", summary_hash) is None
        or not isinstance(row_hashes, list)
        or len(row_hashes) != expected_total_row_count
        or any(
            not isinstance(item, str) or re.fullmatch(r"[0-9a-f]{64}", item) is None
            for item in row_hashes
        )
    ):
        _fail("invalid trusted summary digest")
    summary_body = {
        key: frozen_summary[key]
        for key in (
            "schema_version",
            "organization_id",
            "virtual_table_id",
            "generation",
            "column_ids",
            "row_hashes",
        )
    }
    if hashlib.sha256(_canonical_json_bytes(summary_body)).hexdigest() != summary_hash:
        _fail("trusted summary digest mismatch")
    return (
        expected_organization_id,
        expected_virtual_table_id,
        expected_generation,
        record_limit,
        columns,
        row_hashes,
        expected_total_row_count,
    )


class StoredSnapshotContentVerifier:
    """Incrementally verify one bounded generation, retaining IDs and hashes only.

    Construct with trusted evidence before reading rows, call add_row once for
    each unfiltered mapping, then call finish after the stream ends. Any failure
    poisons the verifier; a finished or failed instance cannot be reused.
    """

    def __init__(
        self,
        *,
        expected_organization_id: UUID,
        expected_virtual_table_id: UUID,
        expected_generation: str,
        expected_total_row_count: int,
        trusted_content_summary: Mapping[str, object],
        expected_column_ids: Mapping[str, str],
        configured_record_limit_bytes: int | None = None,
    ) -> None:
        prepared = _prepare_content_verifier(
            expected_organization_id=expected_organization_id,
            expected_virtual_table_id=expected_virtual_table_id,
            expected_generation=expected_generation,
            expected_total_row_count=expected_total_row_count,
            trusted_content_summary=trusted_content_summary,
            expected_column_ids=expected_column_ids,
            configured_record_limit_bytes=configured_record_limit_bytes,
        )
        (
            self._organization_id,
            self._virtual_table_id,
            self._generation,
            self._record_limit,
            self._column_ids,
            self._expected_hashes,
            self._expected_count,
        ) = prepared
        self._logical_id_hashes: list[tuple[str, str]] = []
        self._logical_ids: set[str] = set()
        self._state = "active"

    def _require_active(self) -> None:
        if self._state != "active":
            _fail("content verifier is not active")

    def add_row(self, source_row: Row) -> None:
        """Validate and hash one mapping, failing immediately on overflow."""
        self._require_active()
        try:
            if len(self._logical_id_hashes) >= self._expected_count:
                _fail("stored content row set overflow")
            if (
                not isinstance(source_row, Mapping)
                or len(source_row) != len(STORED_ROW_FIELDS)
                or set(source_row) != STORED_ROW_FIELDS
            ):
                _fail("invalid stored row shape")
            source_values = source_row.get("values")
            if _compact_values_size(source_values, self._record_limit) > self._record_limit:
                _fail("stored value cells exceed size limit")
            row = dict(source_row)
            row["values"] = dict(source_values)
            logical_id, row_hash = _validate_row(
                row,
                organization_id=self._organization_id,
                virtual_table_id=self._virtual_table_id,
                generation=self._generation,
                column_ids=self._column_ids,
            )
            if logical_id in self._logical_ids:
                _fail("duplicate stored logical identity")
            self._logical_ids.add(logical_id)
            self._logical_id_hashes.append((logical_id, row_hash))
        except Exception as exc:
            self._state = "failed"
            if isinstance(exc, SnapshotContentError):
                raise
            _fail("invalid stored content row")

    def finish(self) -> None:
        """Require exact count and sorted digest, then permanently close the verifier."""
        self._require_active()
        try:
            if len(self._logical_id_hashes) != self._expected_count:
                _fail("stored content row set is incomplete")
            actual_hashes = [
                row_hash
                for _, row_hash in sorted(
                    self._logical_id_hashes, key=lambda pair: pair[0]
                )
            ]
            if actual_hashes != self._expected_hashes:
                _fail("stored content digest mismatch")
            self._state = "finished"
        except Exception as exc:
            self._state = "failed"
            if isinstance(exc, SnapshotContentError):
                raise
            _fail("stored content verification failed")


def verify_stored_snapshot_content(
    *,
    expected_organization_id: UUID,
    expected_virtual_table_id: UUID,
    expected_generation: str,
    expected_total_row_count: int,
    trusted_content_summary: Mapping[str, object],
    expected_column_ids: Mapping[str, str],
    stored_rows: Sequence[Row],
    configured_record_limit_bytes: int | None = None,
) -> None:
    """Verify a bounded sequence using the same incremental verifier as readers.

    The sequence length is checked before trusted inputs or rows are copied. The
    verifier then freezes and validates trusted evidence, hashes one row at a
    time, and retains only logical IDs and hashes. The caller must provide the
    full unfiltered generation projection from one transactionally consistent
    read and separately verify identity/key manifest coverage.
    """
    if (
        type(expected_total_row_count) is not int
        or not len(LEGACY_PAIRS) <= expected_total_row_count <= MAX_ROWS
    ):
        _fail("invalid expected total")
    if (
        isinstance(stored_rows, (str, bytes, bytearray))
        or not isinstance(stored_rows, Sequence)
        or len(stored_rows) != expected_total_row_count
        or len(stored_rows) > MAX_ROWS
    ):
        _fail("stored content row set is incomplete")
    verifier = StoredSnapshotContentVerifier(
        expected_organization_id=expected_organization_id,
        expected_virtual_table_id=expected_virtual_table_id,
        expected_generation=expected_generation,
        expected_total_row_count=expected_total_row_count,
        trusted_content_summary=trusted_content_summary,
        expected_column_ids=expected_column_ids,
        configured_record_limit_bytes=configured_record_limit_bytes,
    )
    try:
        for row in stored_rows:
            verifier.add_row(row)
    except Exception:
        raise
    verifier.finish()
