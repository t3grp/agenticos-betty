"""The Betty DDSS joint snapshot: seven aggregate tables reconciled as one unit.

Synthetic rows only. The endpoint is destructive by design - a row the
snapshot omits is deleted - so the refusals matter as much as the happy
path: an incomplete group, a renamed table, a changed schema, an
incomplete row or an over-limit table must each stop the whole import
before anything is written.
"""

from typing import cast
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, NotFoundError
from app.core.permissions import AuthContext
from app.schemas.virtual_table import (
    BETTY_DDSS_SNAPSHOT_TABLES,
    BettyDdssSnapshotCreate,
    BettyDdssSnapshotName,
    BettyDdssSnapshotRecord,
    BettyDdssSnapshotTable,
    BettyDdssSnapshotTableResult,
    RecordBatchCreate,
    RecordCreate,
    SchemaUpdate,
    TableCreate,
    TableRead,
)
from app.services.virtual_tables import VirtualTableService
from tests.integration.virtual_table_support import cid, column, ctx_for, make_org, make_user

pytestmark = [pytest.mark.anyio, pytest.mark.security]

_NAMES = sorted(BETTY_DDSS_SNAPSHOT_TABLES)
_FIRST = _NAMES[0]


async def _tables(
    service: VirtualTableService, ctx: AuthContext, *, extra_column: bool = False
) -> dict[str, TableRead]:
    tables: dict[str, TableRead] = {}
    for name in _NAMES:
        columns = [column("value", "text")]
        if extra_column and name == _FIRST:
            columns.append(column("spare", "text"))
        tables[name] = await service.create_table(
            ctx, TableCreate(name=f"Betty · {name}", visibility="org", columns=columns)
        )
    return tables


def _snapshot(
    tables: dict[str, TableRead],
    rows: dict[str, list[tuple[str, str]]] | None = None,
) -> BettyDdssSnapshotCreate:
    rows = rows or {}
    return BettyDdssSnapshotCreate(
        tables=[
            BettyDdssSnapshotTable(
                name=cast(BettyDdssSnapshotName, name),
                table_id=table.id,
                columns=[item.id for item in table.columns if not item.archived],
                records=[
                    BettyDdssSnapshotRecord(
                        external_id=external_id,
                        values={cid(table, "value"): value},
                    )
                    for external_id, value in rows.get(name, [])
                ],
            )
            for name, table in tables.items()
        ]
    )


def _entry(data: BettyDdssSnapshotCreate, name: str) -> BettyDdssSnapshotTable:
    return next(table for table in data.tables if table.name == name)


async def test_snapshot_creates_updates_keeps_and_deletes_across_all_seven(
    db: AsyncSession,
) -> None:
    owner = await make_user(db)
    org = await make_org(db, owner=owner)
    ctx = ctx_for(owner, org)
    service = VirtualTableService(db)
    tables = await _tables(service, ctx)
    first, second = tables[_FIRST], tables[_NAMES[1]]

    seeded = await service.create_records(
        ctx,
        first.id,
        RecordBatchCreate(
            records=[
                RecordCreate(external_id="keep", values={cid(first, "value"): "same"}),
                RecordCreate(external_id="change", values={cid(first, "value"): "old"}),
                RecordCreate(external_id="stale", values={cid(first, "value"): "gone"}),
            ]
        ),
    )
    assert not seeded.failed

    result = await service.reconcile_betty_ddss_snapshot(
        ctx,
        _snapshot(
            tables,
            {
                _FIRST: [("keep", "same"), ("change", "new"), ("fresh", "made")],
                _NAMES[1]: [("only", "row")],
            },
        ),
    )

    by_name: dict[str, BettyDdssSnapshotTableResult] = {
        table.name: table for table in result.tables
    }
    assert [table.name for table in result.tables] == _NAMES
    assert by_name[_FIRST].model_dump() == {
        "name": _FIRST,
        "created": 1,
        "updated": 1,
        "unchanged": 1,
        "deleted": 1,
    }
    assert by_name[_NAMES[1]].created == 1
    assert all(by_name[name].created == by_name[name].deleted == 0 for name in _NAMES[2:])
    assert not await service.record_exists(ctx, first.id, "stale")
    changed = await service.get_record_by_external_id(ctx, first.id, "change")
    assert changed.values == {cid(first, "value"): "new"} and changed.revision == 2
    kept = await service.get_record_by_external_id(ctx, first.id, "keep")
    assert kept.revision == 1
    assert await service.record_exists(ctx, second.id, "only")


async def test_snapshot_refusals_write_nothing(db: AsyncSession) -> None:
    owner = await make_user(db)
    org = await make_org(db, owner=owner)
    ctx = ctx_for(owner, org)
    service = VirtualTableService(db)
    tables = await _tables(service, ctx, extra_column=True)
    first = tables[_FIRST]

    # An incomplete group never reaches a table, however it was assembled.
    partial = BettyDdssSnapshotCreate.model_construct(tables=[_entry(_snapshot(tables), _FIRST)])
    with pytest.raises(BadRequestError, match="complete Betty DDSS snapshot"):
        await service.reconcile_betty_ddss_snapshot(ctx, partial)

    # The id must still name the approved table, not just any table.
    other = await service.create_table(
        ctx, TableCreate(name="Not a DDSS table", columns=[column("value", "text")])
    )
    renamed = _snapshot(tables)
    _entry(renamed, _FIRST).table_id = other.id
    with pytest.raises(NotFoundError, match="Table not found"):
        await service.reconcile_betty_ddss_snapshot(ctx, renamed)

    # A schema the snapshot does not name exactly is a changed schema.
    mismatched = _snapshot(tables)
    _entry(mismatched, _FIRST).columns = [uuid4()]
    with pytest.raises(BadRequestError, match="schema changed"):
        await service.reconcile_betty_ddss_snapshot(ctx, mismatched)

    # A row missing a cell is incomplete, even with the right columns named.
    incomplete = _snapshot(tables, {_FIRST: [("row", "value")]})
    _entry(incomplete, _FIRST).records[0].values = {}
    with pytest.raises(BadRequestError, match="row is incomplete"):
        await service.reconcile_betty_ddss_snapshot(ctx, incomplete)

    # Archiving a column after the snapshot was built also changes the schema.
    await service.update_schema(
        ctx,
        first.id,
        SchemaUpdate(
            expected_version=first.schema_version,
            columns=[column("value", "text", id=first.columns[0].id)],
        ),
    )
    with pytest.raises(BadRequestError, match="schema changed"):
        await service.reconcile_betty_ddss_snapshot(ctx, _snapshot(tables))


async def test_snapshot_refuses_a_table_past_the_row_limit(
    db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = await make_user(db)
    org = await make_org(db, owner=owner)
    ctx = ctx_for(owner, org)
    service = VirtualTableService(db)
    tables = await _tables(service, ctx)

    async def over_limit(*_args: object, **_kwargs: object) -> list[object]:
        return [object()] * 5_001

    monkeypatch.setattr(
        "app.services.virtual_tables.records.virtual_table_repo.get_all_records_for_table",
        over_limit,
    )
    with pytest.raises(BadRequestError, match="exceeds the snapshot row limit"):
        await service.reconcile_betty_ddss_snapshot(ctx, _snapshot(tables))


def _table_payload(name: str, **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "name": name,
        "table_id": uuid4(),
        "columns": [uuid4()],
        "records": [],
    }
    payload.update(overrides)
    return payload


def test_snapshot_schema_requires_distinct_keys_and_the_exact_seven() -> None:
    column_id = uuid4()
    with pytest.raises(ValidationError, match="duplicate external ids"):
        BettyDdssSnapshotTable.model_validate(
            _table_payload(
                _FIRST,
                columns=[column_id],
                records=[
                    {"external_id": "row", "values": {str(column_id): "a"}},
                    {"external_id": "row", "values": {str(column_id): "b"}},
                ],
            )
        )
    with pytest.raises(ValidationError, match="duplicate column ids"):
        BettyDdssSnapshotTable.model_validate(
            _table_payload(_FIRST, columns=[column_id, column_id])
        )
    with pytest.raises(ValidationError, match="exactly the seven"):
        BettyDdssSnapshotCreate.model_validate(
            {"tables": [_table_payload(name) for name in [*_NAMES[:-1], _NAMES[0]]]}
        )
    shared_id = uuid4()
    with pytest.raises(ValidationError, match="distinct ids"):
        BettyDdssSnapshotCreate.model_validate(
            {"tables": [_table_payload(name, table_id=shared_id) for name in _NAMES]}
        )
