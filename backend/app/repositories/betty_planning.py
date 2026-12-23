"""The Betty planning import is keyed, not replaced. Retained records are not a read API."""

from collections.abc import Mapping, Sequence
from uuid import UUID

from sqlalchemy import ColumnElement, and_, false, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.models.virtual_table import VirtualTable, VirtualTableRecord
from app.schemas.virtual_table import ColumnDef

TABLE_NAME = "Betty · agg_planning_native"
_COLUMNS = {
    "country_code": "text",
    "sector_scope": "text",
    "slice_key": "text",
    "row_key": "text",
    "payload": "long_text",
    "withheld": "boolean",
    "snapshot_at": "text",
    "scope_marker": "boolean",
}
_SLICES = (
    "atpKpisV2",
    "leversV2",
    "atpRates",
    "partnerFte",
    "partnerAttrition",
    "currentPyramid",
    "themeMap",
    "pipelineThemes",
)


def current_rows(table: VirtualTable, columns: Sequence[ColumnDef]) -> ColumnElement[bool]:
    """Match only this table's published country snapshots, including their markers.

    A keyed import updates the same marker even for an empty country. Never infer
    publication from the newest data row. Keep the marker lookup in the statement
    consuming the records, including when the caller supplied no filters.
    """
    if (
        table.archived_at is not None
        or len(columns) != len(_COLUMNS)
        or any(column.fill is not None for column in columns)
        or {c.label: c.type for c in columns if not c.archived} != _COLUMNS
    ):
        return false()
    keys = {c.label: str(c.id) for c in columns}
    marker = aliased(VirtualTableRecord)
    country = marker.values[keys["country_code"]].astext
    snapshot = marker.values[keys["snapshot_at"]].astext
    # The import serializes its JSONB cell as text. The version flag excludes
    # pre-policy imports, even a legacy marker with a seemingly recent date.
    valid = and_(
        or_(marker.cell_meta.is_(None), marker.cell_meta == {}),
        marker.external_id == func.concat(country, "|all|__scope__|__scope__"),
        marker.values[keys["sector_scope"]].astext == "all",
        marker.values[keys["slice_key"]].astext == "__scope__",
        marker.values[keys["row_key"]].astext == "__scope__",
        marker.values[keys["scope_marker"]].astext == "true",
        marker.values[keys["withheld"]].astext == "false",
        marker.values[keys["payload"]].astext.in_(('{"planning": 2}', '{"planning":2}')),
        func.btrim(snapshot) != "",
    )
    published = (
        select(country, func.max(snapshot))
        .where(
            marker.organization_id == table.organization_id,
            marker.table_id == table.id,
            or_(
                marker.values[keys["scope_marker"]].astext == "true",
                marker.values[keys["slice_key"]].astext == "__scope__",
            ),
        )
        .group_by(country)
        .having(func.count() == 1, func.bool_and(valid.is_(True)))
    )
    row = VirtualTableRecord
    scope = row.values[keys["country_code"]].astext
    kind = row.values[keys["slice_key"]].astext
    key = row.values[keys["row_key"]].astext
    flag = row.values[keys["scope_marker"]].astext
    return and_(
        row.organization_id == table.organization_id,
        row.table_id == table.id,
        # An old agent note or source link can survive a keyed refresh.
        or_(row.cell_meta.is_(None), row.cell_meta == {}),
        scope.in_(("SG", "TH", "MY", "ID")),
        row.values[keys["sector_scope"]].astext == "all",
        row.external_id == func.concat(scope, "|all|", kind, "|", key),
        tuple_(scope, row.values[keys["snapshot_at"]].astext).in_(published),
        or_(
            and_(flag == "true", kind == "__scope__", key == "__scope__"),
            and_(flag == "false", kind.in_(_SLICES), key != "__scope__"),
        ),
    )


async def is_current(
    db: AsyncSession,
    *,
    table: VirtualTable,
    columns: Sequence[ColumnDef],
    record_id: UUID,
    values: Mapping[str, object],
) -> bool:
    """A record id alone does not authorize a previous version of its cells."""
    found = await db.scalar(
        select(VirtualTableRecord.id).where(
            VirtualTableRecord.id == record_id,
            VirtualTableRecord.values == dict(values),
            current_rows(table, columns),
        )
    )
    return found is not None
