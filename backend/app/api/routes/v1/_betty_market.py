"""Read helpers and response models for the Betty market API routes."""

import json
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.api.deps import Auth, VirtualTableSvc
from app.schemas.virtual_table import RecordFilter, RecordQuery, RecordSort, TableRead

_COUNTRY_COLUMN = "country_code"
_SNAPSHOT_COLUMN = "snapshot_at"
_DDSS_TABLE = "Betty · agg_ddss_native"
_DDSS_COUNTRIES = {"SG", "TH", "MY", "ID"}
_WITHHELD_TOTAL_FIELDS = ["overdue_roles", "critical_roles", "high_roles", "mean_aging_days"]


class BettyMarketRowRead(BaseModel):
    model_config = ConfigDict(extra="forbid")

    country_code: str
    sector_scope: str
    slice_key: str
    row_key: str
    payload: dict[str, object]
    withheld: bool
    snapshot_at: str
    scope_marker: bool


class BettyMarketRead(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rows: list[BettyMarketRowRead]


def _column_ids(table: TableRead) -> dict[str, UUID]:
    return {column.label: column.id for column in table.columns if not column.archived}


def _read_payload(value: object) -> dict[str, object] | None:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (TypeError, ValueError):
            return None
    return value if isinstance(value, dict) else None


async def _read_ddss_table(service: VirtualTableSvc, ctx: Auth) -> TableRead | None:
    tables = await service.list_tables(ctx, search=_DDSS_TABLE, limit=100)
    match = next(
        (table for table in tables.items if table.name == _DDSS_TABLE and not table.archived_at),
        None,
    )
    return await service.describe_table(ctx, match.id) if match else None


async def _read_markers(
    service: VirtualTableSvc,
    ctx: Auth,
    table_id: UUID,
    column_ids: dict[str, UUID],
) -> dict[str, str]:
    result = await service.list_records(
        ctx,
        table_id,
        RecordQuery(
            columns=[column_ids[_COUNTRY_COLUMN], column_ids[_SNAPSHOT_COLUMN]],
            filters=[
                RecordFilter(column_id=column_ids["sector_scope"], op="eq", value="all"),
                RecordFilter(column_id=column_ids["scope_marker"], op="eq", value=True),
            ],
            sort=RecordSort(by="created_at", direction="desc"),
            limit=100,
        ),
    )
    markers: dict[str, str] = {}
    for record in result.items:
        country = record.values.get(str(column_ids[_COUNTRY_COLUMN]))
        snapshot = record.values.get(str(column_ids[_SNAPSHOT_COLUMN]))
        if isinstance(country, str) and isinstance(snapshot, str):
            if snapshot > markers.get(country, ""):
                markers[country] = snapshot
    if result.has_more and not _DDSS_COUNTRIES.issubset(markers):
        return {}
    return markers


async def _read_snapshot_rows(
    service: VirtualTableSvc,
    ctx: Auth,
    table_id: UUID,
    column_ids: dict[str, UUID],
    country: str,
    snapshot: str,
) -> list[BettyMarketRowRead] | None:
    labels = [_COUNTRY_COLUMN, "slice_key", "payload", _SNAPSHOT_COLUMN]
    result = await service.list_records(
        ctx,
        table_id,
        RecordQuery(
            columns=[column_ids[label] for label in labels],
            filters=[
                RecordFilter(column_id=column_ids[_COUNTRY_COLUMN], op="eq", value=country),
                RecordFilter(column_id=column_ids["sector_scope"], op="eq", value="all"),
                RecordFilter(column_id=column_ids[_SNAPSHOT_COLUMN], op="eq", value=snapshot),
                RecordFilter(column_id=column_ids["slice_key"], op="eq", value="totals"),
            ],
            sort=RecordSort(by="created_at", direction="asc"),
            limit=10,
        ),
    )
    if result.has_more:
        return None

    rows: list[BettyMarketRowRead] = [
        BettyMarketRowRead(
            country_code=country,
            sector_scope="all",
            slice_key="__scope__",
            row_key="__scope__",
            payload={},
            withheld=True,
            snapshot_at=snapshot,
            scope_marker=True,
        )
    ]
    for record in result.items:
        values = {label: record.values.get(str(column_ids[label])) for label in labels}
        raw = _read_payload(values["payload"])
        if raw is None:
            return None
        count = raw.get("demand_roles")
        safe_count = (
            count
            if isinstance(count, int) and not isinstance(count, bool) and count >= 5
            else None
        )
        withheld_fields = list(_WITHHELD_TOTAL_FIELDS)
        if safe_count is None:
            withheld_fields.append("demand_roles")
        rows.append(
            BettyMarketRowRead(
                country_code=country,
                sector_scope="all",
                slice_key="totals",
                row_key="totals",
                payload={"demand_roles": safe_count, "_withheld_fields": withheld_fields},
                withheld=safe_count is None,
                snapshot_at=snapshot,
                scope_marker=False,
            )
        )
    return rows


async def read_ddss_market(service: VirtualTableSvc, ctx: Auth) -> BettyMarketRead:
    table = await _read_ddss_table(service, ctx)
    if table is None:
        return BettyMarketRead(rows=[])
    ids = _column_ids(table)
    required = {
        _COUNTRY_COLUMN,
        _SNAPSHOT_COLUMN,
        "sector_scope",
        "slice_key",
        "payload",
        "scope_marker",
    }
    if not required.issubset(ids):
        return BettyMarketRead(rows=[])
    markers = await _read_markers(service, ctx, table.id, ids)
    rows: list[BettyMarketRowRead] = []
    for country, snapshot in markers.items():
        current = await _read_snapshot_rows(service, ctx, table.id, ids, country, snapshot)
        if current is None:
            return BettyMarketRead(rows=[])
        rows.extend(current)
    return BettyMarketRead(rows=rows)
