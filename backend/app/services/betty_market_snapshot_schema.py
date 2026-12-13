"""Resolve Betty snapshot cell IDs from the table's persisted schema."""

from collections.abc import Mapping
from uuid import UUID

from pydantic import ValidationError

from app.schemas.virtual_table import ColumnDef
from app.services.betty_market_snapshot_content import IMPORTER_COLUMN_TYPES, ROW_ORDER


_INVALID_SCHEMA = "invalid Betty market snapshot schema"


def resolve_importer_column_ids(
    *,
    persisted_columns: object,
    expected_schema_version: object,
    actual_schema_version: object,
) -> dict[str, str]:
    """Return importer field -> column UUID from the actual persisted ColumnDef JSON.

    Both schema versions are explicit inputs from the caller's trusted context.
    They must be positive, exact integers (not bools), and equal. Column IDs are
    taken only from the persisted schema; this resolver never accepts IDs from
    the expected schema or another caller-supplied mapping.

    Archived columns are ignored as the importer does. Extra active columns are
    allowed, but each required importer label must occur exactly once and have
    the importer's expected type. All nine ROW_ORDER fields, including payload,
    are required.
    """
    if (
        type(expected_schema_version) is not int
        or expected_schema_version <= 0
        or type(actual_schema_version) is not int
        or actual_schema_version <= 0
        or expected_schema_version != actual_schema_version
        or not isinstance(persisted_columns, list)
    ):
        raise ValueError(_INVALID_SCHEMA)

    required_labels = set(ROW_ORDER)
    by_label: dict[str, ColumnDef] = {}
    seen_ids: set[UUID] = set()
    try:
        for raw_column in persisted_columns:
            if not isinstance(raw_column, Mapping):
                raise ValueError(_INVALID_SCHEMA)

            raw_id = raw_column.get("id")
            raw_label = raw_column.get("label")
            if (
                type(raw_id) is not str
                or type(raw_label) is not str
                or ("archived" in raw_column and type(raw_column["archived"]) is not bool)
            ):
                raise ValueError(_INVALID_SCHEMA)

            column_id = UUID(raw_id)
            if str(column_id) != raw_id or column_id in seen_ids:
                raise ValueError(_INVALID_SCHEMA)
            seen_ids.add(column_id)

            column = ColumnDef.model_validate(raw_column)
            if column.label != raw_label:
                raise ValueError(_INVALID_SCHEMA)
            if column.archived or column.label not in required_labels:
                continue
            if column.label in by_label:
                raise ValueError(_INVALID_SCHEMA)
            by_label[column.label] = column
    except (ValidationError, TypeError, ValueError):
        raise ValueError(_INVALID_SCHEMA) from None

    if set(by_label) != required_labels:
        raise ValueError(_INVALID_SCHEMA)

    resolved: dict[str, str] = {}
    for field in ROW_ORDER:
        column = by_label[field]
        if column.type != IMPORTER_COLUMN_TYPES[field]:
            raise ValueError(_INVALID_SCHEMA)
        resolved[field] = str(column.id)
    return resolved
