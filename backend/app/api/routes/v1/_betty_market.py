"""Read helpers and response models for the Betty market API routes."""

import json
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.api.deps import Auth, VirtualTableSvc
from app.schemas.virtual_table import RecordFilter, RecordQuery, RecordSort, TableRead

_COUNTRY_COLUMN = "country_code"
_SNAPSHOT_COLUMN = "snapshot_at"
_DDSS_TABLE = "Betty · agg_ddss_native"
_DDSS_COUNTRIES = {"SG", "TH", "MY", "ID"}
_GROUPING_KEYS = ["country_code", "cluster", "role_job_family_group"]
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
    ids: dict[str, UUID] = {}
    for column in table.columns:
        if column.archived:
            continue
        if column.label in ids:
            return {}
        ids[column.label] = column.id
    return ids


def _unique_fields(pairs: list[tuple[str, object]]) -> dict[str, object]:
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate DDSS payload field")
    return fields


def _read_payload(value: object) -> dict[str, object] | None:
    if isinstance(value, str):
        try:
            value = json.loads(value, object_pairs_hook=_unique_fields)
        except TypeError, ValueError, RecursionError:
            return None
    return value if isinstance(value, dict) else None


async def _read_ddss_table(service: VirtualTableSvc, ctx: Auth) -> TableRead | None:
    tables = await service.list_tables(ctx, search=_DDSS_TABLE, limit=100)
    matches = [
        table for table in tables.items if table.name == _DDSS_TABLE and not table.archived_at
    ]
    if tables.total != len(tables.items) or len(matches) != 1:
        return None
    return await service.describe_table(ctx, matches[0].id)


async def _read_markers(
    service: VirtualTableSvc,
    ctx: Auth,
    table_id: UUID,
    column_ids: dict[str, UUID],
) -> dict[str, str]:
    labels = [
        _COUNTRY_COLUMN,
        _SNAPSHOT_COLUMN,
        "slice_key",
        "row_key",
        "scope_marker",
        "sector_scope",
    ]
    result = await service.list_records(
        ctx,
        table_id,
        RecordQuery(
            columns=[column_ids[label] for label in labels],
            filters=[
                RecordFilter(column_id=column_ids["sector_scope"], op="eq", value="all"),
                RecordFilter(column_id=column_ids["scope_marker"], op="eq", value=True),
            ],
            sort=RecordSort(by="created_at", direction="desc"),
            limit=100,
        ),
    )
    # The producer stamps exactly one marker per country in a single statement.
    # Never pick a winner among conflicting markers or mix refresh generations.
    if result.has_more or result.skip != 0 or len(result.items) != len(_DDSS_COUNTRIES):
        return {}
    markers: dict[str, str] = {}
    for record in result.items:
        values = {label: record.values.get(str(column_ids[label])) for label in labels}
        country = values[_COUNTRY_COLUMN]
        snapshot = values[_SNAPSHOT_COLUMN]
        if (
            not isinstance(country, str)
            or country not in _DDSS_COUNTRIES
            or country in markers
            or not isinstance(snapshot, str)
            or values["scope_marker"] is not True
            or values["sector_scope"] != "all"
            or values["slice_key"] != "__scope__"
            or values["row_key"] != "__scope__"
        ):
            return {}
        try:
            stamp = datetime.fromisoformat(snapshot)
            if stamp.strftime("%Y-%m-%dT%H:%M:%S.%fZ") != snapshot:
                return {}
        except ValueError:
            return {}
        markers[country] = snapshot
    return markers if len(set(markers.values())) == 1 else {}


def _safe_total(payload: object) -> int | None:
    raw = _read_payload(payload)
    if (
        raw is None
        or set(raw)
        != {
            "safe_total_version",
            "grouping_keys",
            "keys_verified",
            "groups_safe",
            "residual_safe",
            "total_complete",
            "_withheld_fields",
            "demand_roles",
        }
        or raw.get("safe_total_version") != "ddss-safe-total-v1"
        or raw.get("grouping_keys") != _GROUPING_KEYS
        or raw.get("keys_verified") is not True
        or raw.get("groups_safe") is not True
        or raw.get("residual_safe") is not True
        or raw.get("total_complete") is not True
        or raw.get("_withheld_fields") != _WITHHELD_TOTAL_FIELDS
    ):
        return None
    count = raw.get("demand_roles")
    return count if type(count) is int and 5 <= count <= 2_147_483_647 else None


async def _read_snapshot_rows(
    service: VirtualTableSvc,
    ctx: Auth,
    table_id: UUID,
    column_ids: dict[str, UUID],
    country: str,
    snapshot: str,
) -> list[BettyMarketRowRead] | None:
    labels = [
        _COUNTRY_COLUMN,
        _SNAPSHOT_COLUMN,
        "sector_scope",
        "slice_key",
        "scope_marker",
        "withheld",
        "payload",
    ]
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
    if result.has_more or result.skip != 0 or len(result.items) != 1:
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
    record = result.items[0]
    values = {label: record.values.get(str(column_ids[label])) for label in labels}
    if (
        values[_COUNTRY_COLUMN] != country
        or values[_SNAPSHOT_COLUMN] != snapshot
        or values["sector_scope"] != "all"
        or values["slice_key"] != "totals"
        or values["scope_marker"] is not False
    ):
        return None
    count = _safe_total(values["payload"]) if values["withheld"] is False else None
    if count is not None:
        rows.append(
            BettyMarketRowRead(
                country_code=country,
                sector_scope="all",
                slice_key="totals",
                row_key="totals",
                payload={"demand_roles": count, "_withheld_fields": _WITHHELD_TOTAL_FIELDS},
                withheld=False,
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
        "row_key",
        "withheld",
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
    # A refresh may replace the markers while we read the four country totals.
    if markers and await _read_markers(service, ctx, table.id, ids) != markers:
        return BettyMarketRead(rows=[])
    return BettyMarketRead(rows=rows)
