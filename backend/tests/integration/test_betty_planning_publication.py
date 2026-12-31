"""Synthetic keyed refreshes. No dashboard filter or client cache participates."""

import json
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, NotFoundError
from app.db.models.organization import OrganizationMember
from app.repositories import virtual_table_repo
from app.repositories import virtual_table_trigger as trigger_repo
from app.schemas.virtual_table import (
    RecordBatchCreate,
    RecordCountQuery,
    RecordCreate,
    RecordExportQuery,
    RecordQuery,
    RecordRestore,
    RecordSort,
    RecordUpdate,
    SchemaUpdate,
    TableCreate,
    TableRead,
    TableScope,
    TableUpdate,
)
from app.services.virtual_tables import ReadDeadline, VirtualTableService
from app.services.virtual_tables.computed import linked_table_access
from app.services.virtual_tables.record_sources import from_agent
from tests.integration.virtual_table_support import cid, column, ctx_for, make_org, make_user

pytestmark = [pytest.mark.anyio, pytest.mark.security]

_NAME = "Betty · agg_planning_native"
_SCOPE = "__scope__"


def _row(
    table: TableRead, snapshot: str, kind: str, key: str, payload: dict[str, object]
) -> RecordCreate:
    return RecordCreate(
        external_id=f"SG|all|{kind}|{key}",
        values={
            cid(table, "country_code"): "SG",
            cid(table, "sector_scope"): "all",
            cid(table, "slice_key"): kind,
            cid(table, "row_key"): key,
            cid(table, "payload"): json.dumps(payload),
            cid(table, "withheld"): False,
            cid(table, "snapshot_at"): snapshot,
            cid(table, "scope_marker"): kind == _SCOPE,
        },
    )


async def test_unfiltered_reads_exclude_legacy_and_withdrawn_plans(db: AsyncSession) -> None:
    owner, viewer = await make_user(db), await make_user(db)
    org = await make_org(db, owner=owner)
    db.add(OrganizationMember(id=uuid4(), organization_id=org.id, user_id=viewer.id, role="viewer"))
    await db.flush()
    ctx, reader = ctx_for(owner, org), ctx_for(viewer, org, "viewer")
    service = VirtualTableService(db)
    table = await service.create_table(
        ctx,
        TableCreate(
            name=_NAME,
            visibility="org",
            columns=[
                column("country_code", "text"),
                column("sector_scope", "text"),
                column("slice_key", "text"),
                column("row_key", "text"),
                column("payload", "long_text"),
                column("withheld", "boolean"),
                column("snapshot_at", "text"),
                column("scope_marker", "boolean"),
            ],
        ),
    )

    async def refresh(*rows: RecordCreate) -> None:
        result = await service.create_records(
            ctx, table.id, RecordBatchCreate(records=list(rows), update_existing=True)
        )
        assert not result.failed

    await refresh(
        _row(table, "old", _SCOPE, _SCOPE, {}),
        _row(table, "old", "levers", "bot", {"value": 5}),
        _row(table, "old", "leversV2", "rent", {"value": 8}),
        _row(table, "old", "atpKpis", "joiners", {"count": 37}),
    )
    assert not (await service.list_records(reader, table.id, RecordQuery())).items

    await refresh(_row(table, "published", _SCOPE, _SCOPE, {"planning": 2}))
    released = _row(table, "published", "leversV2", "build", {"value": 40})
    receipt = await service.create_record(ctx, table.id, released, operation_key="planning-release")
    record_id = receipt.record.id
    marker_key = "SG|all|__scope__|__scope__"
    published = await service.get_record_by_external_id(reader, table.id, marker_key)
    await refresh(_row(table, "published", "themeMap", "theme", {"label": "retired"}))
    assert (await service.get_record(reader, table.id, record_id)).values == released.values
    with from_agent(None):
        await refresh(_row(table, "published", "atpKpisV2", "joiners", {"count": 100}))
    assert (await service.count_records(reader, table.id, RecordCountQuery())).count == 4
    # A matching stamp in another country has no authority without its own marker.
    stray = _row(table, "published", "leversV2", "borrow", {"value": 10})
    stray.external_id = "TH|all|leversV2|borrow"
    stray.values[cid(table, "country_code")] = "TH"
    await refresh(stray)
    assert (await service.count_records(reader, table.id, RecordCountQuery())).count == 4

    # Same marker key, no replacement lever. Retain the old rows and inject
    # legacy slices with the new timestamp so a date-only guard cannot pass.
    await refresh(
        _row(table, "withdrawn", _SCOPE, _SCOPE, {"planning": 2}),
        _row(table, "withdrawn", "levers", "bot", {"value": 5}),
        _row(table, "withdrawn", "atpKpis", "joiners", {"count": 37}),
        _row(table, "withdrawn", "themeMap", "theme", {"label": "safe"}),
    )
    # Both keys remain visible, but neither an earlier payload nor the
    # marker that would re-enable the retired rows may be recovered.
    marker = await service.get_record_by_external_id(ctx, table.id, marker_key)
    theme = await service.get_record_by_external_id(reader, table.id, "SG|all|themeMap|theme")
    assert marker.id == published.id and marker.revision == published.revision + 1
    assert theme.revision == 2 and theme.values[cid(table, "payload")] == '{"label": "safe"}'
    for current in (marker, theme):
        for who in (reader, ctx):
            with pytest.raises(NotFoundError):
                await service.list_revisions(who, table.id, current.id)
        with pytest.raises(NotFoundError, match="Table not found"):
            await service.restore_revision(
                ctx,
                table.id,
                current.id,
                current.revision - 1,
                RecordRestore(expected_revision=current.revision),
            )
    assert (await service.get_record(reader, table.id, marker.id)).revision == marker.revision
    retype = SchemaUpdate(
        expected_version=table.schema_version,
        columns=[
            column(item.label, "integer" if item.label == "payload" else item.type, id=item.id)
            for item in table.columns
        ],
    )
    with pytest.raises(BadRequestError, match="planning import schema is fixed"):
        await service.preview_schema(ctx, table.id, retype)

    media = await virtual_table_repo.create_media(
        db, organization_id=org.id, table_id=table.id, mime_type="image/png", data=b"retired"
    )
    with pytest.raises(NotFoundError):
        await service.read_image(reader, table.id, media.id)
    with pytest.raises(NotFoundError, match="Table not found"):
        await service.read_record_file(reader, table.id, theme.id, table.columns[0].id, uuid4())
    with pytest.raises(NotFoundError):
        await service.list_comments(reader, table.id, theme.id)
    with pytest.raises(NotFoundError):
        await service.comment_answers(ctx, table.id, theme.id)
    with pytest.raises(NotFoundError):
        await service.fill_status(reader, table.id, table.columns[0].id)
    with pytest.raises(NotFoundError):
        await service.linked_from(reader, table.id, record_id)
    imports = await service.list_imports(reader, table.id)
    assert imports.records == 2 and not imports.imports
    agents = await service.list_tables(reader, search=_NAME, scope=TableScope.AGENTS)
    assert not agents.items and agents.scopes.agents == 0
    retained = await virtual_table_repo.get_record(
        db, record_id, table_id=table.id, organization_id=org.id
    )
    assert retained is not None and retained.values == released.values
    with pytest.raises(NotFoundError):
        await service.update_record(
            ctx,
            table.id,
            record_id,
            RecordUpdate(expected_revision=1, values={cid(table, "snapshot_at"): "withdrawn"}),
        )
    assert await trigger_repo.creation_snapshot(db, record_id=record_id, revision=1) is None
    assert await linked_table_access(db, reader, table.id) is None
    for who in (reader, ctx):
        page = await service.list_records(who, table.id, RecordQuery())
        assert {item.values[cid(table, "slice_key")] for item in page.items} == {_SCOPE, "themeMap"}
        assert not page.has_more
        assert (await service.count_records(who, table.id, RecordCountQuery())).count == 2
        summary = await service.list_tables(who, search=_NAME)
        assert summary.items[0].record_count == 2
        assert not await service.record_exists(who, table.id, "SG|all|leversV2|build")
        with pytest.raises(NotFoundError):
            await service.get_record(who, table.id, record_id)
        with pytest.raises(NotFoundError):
            await service.get_record_by_external_id(who, table.id, "SG|all|levers|bot")
        with pytest.raises(NotFoundError):
            await service.get_record_body(who, table.id, record_id)

    exported = await service.export_records(reader, table.id, RecordExportQuery())
    csv = "".join([line async for line in exported.lines])
    assert "themeMap" in csv and "levers" not in csv and "atpKpis" not in csv
    payload = cid(table, "payload")
    bound = await service.read_bound(
        reader,
        table_id=table.id,
        columns=table.columns,
        filters=[],
        sort=RecordSort(),
        column_ids=[item.id for item in table.columns if str(item.id) == payload],
        shape=lambda row: {"payload": row.values[payload]},
        max_records=100,
        max_bytes=100_000,
        deadline=ReadDeadline(60, 10_000),
    )
    assert {row["payload"] for row in bound.records} == {'{"planning": 2}', '{"label": "safe"}'}
    with pytest.raises(NotFoundError):
        await service.create_record(ctx, table.id, released, operation_key="planning-release")
    with pytest.raises(BadRequestError):
        await service.update_table(ctx, table.id, TableUpdate(name="Unrestricted"))

    # Metadata is outside the keyed import and may quote the previous payload.
    stored = await virtual_table_repo.get_record(
        db, theme.id, table_id=table.id, organization_id=org.id
    )
    assert stored is not None
    stored.cell_meta = {
        payload: {"state": "failed", "note": "retired", "filled_at": "2026-01-01T00:00:00Z"}
    }
    await db.flush()
    assert (await service.count_records(reader, table.id, RecordCountQuery())).count == 1
    with pytest.raises(NotFoundError):
        await service.get_record(reader, table.id, theme.id)

    # Neither the old snapshot nor independent records are a fallback.
    await refresh(_row(table, "withdrawn", _SCOPE, _SCOPE, {}))
    assert not (await service.list_records(ctx, table.id, RecordQuery())).items

    # A similar table in the same organization keeps ordinary Tables behavior.
    ordinary = await service.create_table(
        ctx,
        TableCreate(name=f"{_NAME} notes", visibility="org", columns=[column("Note", "text")]),
    )
    note = RecordCreate(values={cid(ordinary, "Note"): "ordinary"})
    created = await service.create_record(ctx, ordinary.id, note)
    assert (await service.get_record(reader, ordinary.id, created.record.id)).values == note.values
    assert (await service.list_revisions(reader, ordinary.id, created.record.id)).items
    assert not (await service.list_comments(reader, ordinary.id, created.record.id)).items
    preview = await service.preview_schema(
        ctx,
        ordinary.id,
        SchemaUpdate(
            expected_version=ordinary.schema_version,
            columns=[column("Note", "integer", id=ordinary.columns[0].id)],
        ),
    )
    assert preview.columns[0].unconvertible == 1


async def test_planning_schema_batch_replay_and_unchanged_withdrawn_row_are_refused(
    db: AsyncSession,
) -> None:
    owner = await make_user(db)
    org = await make_org(db, owner=owner)
    ctx = ctx_for(owner, org)
    service = VirtualTableService(db)
    table = await service.create_table(
        ctx,
        TableCreate(
            name=_NAME,
            visibility="org",
            columns=[
                column("country_code", "text"),
                column("sector_scope", "text"),
                column("slice_key", "text"),
                column("row_key", "text"),
                column("payload", "long_text"),
                column("withheld", "boolean"),
                column("snapshot_at", "text"),
                column("scope_marker", "boolean"),
            ],
        ),
    )

    async def refresh(*rows: RecordCreate) -> None:
        result = await service.create_records(
            ctx, table.id, RecordBatchCreate(records=list(rows), update_existing=True)
        )
        assert not result.failed

    await refresh(
        _row(table, "published", _SCOPE, _SCOPE, {"planning": 2}),
        _row(table, "published", "leversV2", "build", {"value": 40}),
    )
    lever = await service.get_record_by_external_id(ctx, table.id, "SG|all|leversV2|build")

    # The import schema is fixed: a real schema change, not just a preview,
    # is refused rather than rewriting every retained cell.
    with pytest.raises(BadRequestError, match="planning import schema is fixed"):
        await service.update_schema(
            ctx,
            table.id,
            SchemaUpdate(
                expected_version=table.schema_version,
                columns=[
                    column(
                        item.label, "integer" if item.label == "payload" else item.type, id=item.id
                    )
                    for item in table.columns
                ],
            ),
        )

    # A keyed batch lands once; its replay must not answer with counts that
    # describe retained planning rows.
    batch = RecordBatchCreate(
        records=[_row(table, "published", "themeMap", "theme", {"label": "safe"})],
        update_existing=True,
    )
    result, replayed = await service.write_batch(
        ctx, table.id, batch, operation_key="planning-batch"
    )
    assert result.created == 1 and not replayed
    with pytest.raises(NotFoundError, match="Record not found"):
        await service.write_batch(ctx, table.id, batch, operation_key="planning-batch")

    # An update that changes nothing answers with the current row while it
    # is published, and with not-found once the snapshot is withdrawn: the
    # no-op path must not become a way to read a retained row back.
    unchanged = await service.update_record(
        ctx,
        table.id,
        lever.id,
        RecordUpdate(expected_revision=lever.revision, values=dict(lever.values)),
    )
    assert unchanged.record.id == lever.id and unchanged.record.revision == lever.revision
    await refresh(_row(table, "withdrawn", _SCOPE, _SCOPE, {}))
    with pytest.raises(NotFoundError, match="Record not found"):
        await service.update_record(
            ctx,
            table.id,
            lever.id,
            RecordUpdate(expected_revision=lever.revision, values=dict(lever.values)),
        )
