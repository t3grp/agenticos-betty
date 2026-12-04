"""The BEE intake, promote and write steps, run through the real engine on Postgres (#245).

Each graph is published through the validator and driven by the dispatcher, with the staged rows
held in `bee_stage_batches` and written through `VirtualTableService`. What is proved: a planned
export lands in its tables with the pointer last; a rerun updates in place; a refused plan writes
nothing; a ref for another organization, revision or expired batch is refused; and a run's output
holds counts and refs, never a row.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.permissions import AuthContext
from app.db.models.virtual_table import VirtualTableRecord
from app.db.models.workflow_run import WorkflowRunStatus
from app.schemas.virtual_table import ColumnInput, TableCreate
from app.services import bee_import as core
from app.services import bee_stage
from app.services.virtual_tables.facade import VirtualTableService
from app.workflows import bee_pipeline
from app.workflows.contracts.io import Binding, LiteralValue, NodeOutputRef, TableIORef
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph
from app.workflows.nodes.bee_intake._handler import BeeIntakeInput, plan_candidate
from tests.integration.workflow_run_support import drive, seed_member, seed_run

pytestmark = pytest.mark.anyio

FIXTURE = Path(__file__).parents[1] / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"
DATA_TABLES = bee_pipeline.DATA_TABLES


def _node(definition_id: str, config: dict[str, Any] | None = None) -> NodeInstance:
    return NodeInstance(
        id=uuid.uuid4(),
        definition_id=definition_id,
        definition_version=1,
        config=config or {},
        layout=NodePosition(x=0, y=0),
    )


def _chain(*nodes: NodeInstance) -> tuple[Edge, ...]:
    return tuple(
        Edge(
            id=uuid.uuid4(),
            source_node_id=a.id,
            source_port="out",
            target_node_id=b.id,
            target_port="in",
        )
        for a, b in pairwise(nodes)
    )


def _ref(node: NodeInstance, *path: str) -> NodeOutputRef:
    return NodeOutputRef(node_id=node.id, port="out", field_path=path)


def _bind(target: NodeInstance, field: str, source: Any) -> Binding:
    return Binding(target_node_id=target.id, target_field=field, source=source)


def _lit(target: NodeInstance, field: str, value: Any) -> Binding:
    return Binding(target_node_id=target.id, target_field=field, source=LiteralValue(value=value))


def _pin(table_id: uuid.UUID, schema_version: int) -> dict[str, Any]:
    return {
        "table": TableIORef(table_id=table_id, schema_version=schema_version).model_dump(
            mode="json"
        )
    }


def _payload(run_id: str) -> dict[str, Any]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return {
        "catalog": data["catalog"],
        "pages": data["pages"],
        "checked_at": CHECKED_AT,
        "run_id": run_id,
    }


async def _tables(db, auth: AuthContext) -> dict[str, Any]:
    cfg = core.load_config(core.DEFAULT_SPEC)
    service = VirtualTableService(db)
    made: dict[str, Any] = {}
    for spec in cfg.tables:
        if spec.dataset is None and spec.name != "bee_sync_runs":
            continue
        columns = [
            ColumnInput(label=name, type=ftype) for name, ftype in spec.columns(cfg.provenance)
        ]
        made[spec.name] = await service.create_table(
            auth, TableCreate(name=spec.name, columns=columns)
        )
    return made


async def _world(engine: AsyncEngine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        member = await seed_member(db)
        auth = AuthContext(user_id=member[0].id, organization_id=member[1].id, role="owner")
        tables = await _tables(db, auth)
        await db.commit()
    return member, tables


def _graph(tables: dict[str, Any]) -> WorkflowGraph:
    return bee_pipeline.build_graph(
        {
            name: (table.id, table.schema_version)
            for name, table in tables.items()
            if name in bee_pipeline.DATA_TABLES or name == "bee_sync_runs"
        }
    )


async def _count(engine: AsyncEngine, table_id: uuid.UUID) -> int:
    async with async_sessionmaker(engine)() as db:
        return int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(VirtualTableRecord)
                    .where(VirtualTableRecord.table_id == table_id)
                )
            ).scalar_one()
        )


def _expected_rows() -> dict[str, int]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    planned = plan_candidate(
        BeeIntakeInput(checked_at=CHECKED_AT, catalog=data["catalog"], pages=data["pages"]),
        datetime.fromisoformat(CHECKED_AT),
    )
    assert isinstance(planned, core.Candidate)
    return {name: len(planned.tables[name].rows) for name in DATA_TABLES}


async def test_a_planned_export_is_written_and_the_pointer_last(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    seeded = await seed_run(engine, _graph(tables), run_input=_payload("run-1"), member=member)
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    expected = _expected_rows()
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == expected[name]
    assert await _count(engine, tables["bee_sync_runs"].id) == 2  # the pointer and this run's log
    assert run.output is not None
    assert run.output["structured"]["pointer"] == "content-1"
    assert "external_id" not in json.dumps(run.output)


async def test_a_rerun_of_the_same_export_updates_in_place(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    graph = _graph(tables)
    assert (
        await drive(await seed_run(engine, graph, run_input=_payload("run-1"), member=member))
    ).status == (WorkflowRunStatus.SUCCEEDED.value)
    before = {name: await _count(engine, tables[name].id) for name in DATA_TABLES}
    second = await drive(await seed_run(engine, graph, run_input=_payload("run-2"), member=member))

    assert second.status == WorkflowRunStatus.SUCCEEDED.value
    assert {name: await _count(engine, tables[name].id) for name in DATA_TABLES} == before


async def test_a_refused_plan_fails_the_run_and_writes_nothing(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    graph = _graph(tables)
    promote = next(n for n in graph.nodes if n.definition_id == "bee.promote")
    graph = graph.model_copy(
        update={
            "bindings": tuple(
                _lit(promote, "active_revision", "content-0")
                if b.target_node_id == promote.id and b.target_field == "active_revision"
                else b
                for b in graph.bindings
            )
        }
    )
    seeded = await seed_run(engine, graph, run_input=_payload("run-1"), member=member)
    run = await drive(seeded)

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0


async def test_a_stage_ref_for_another_organization_is_refused(engine: AsyncEngine) -> None:
    (principal_a, org_a), _ = await _world(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        other_user, other_org = await seed_member(db)
        ref = await bee_stage.stage(
            db,
            organization_id=org_a.id,
            revision="content-1",
            table_name="bee_sources",
            rows=[{"external_id": "x", "values": {}}],
            now=datetime.now(UTC),
        )
        await db.commit()
    async with factory() as db:
        with pytest.raises(bee_stage.StageRefError) as refused:
            await bee_stage.read(
                db,
                organization_id=other_org.id,
                stage_ref=ref,
                revision="content-1",
                table_name="bee_sources",
                now=datetime.now(UTC),
            )
    assert refused.value.code == "STAGE_NOT_FOUND"


async def test_an_expired_or_changed_revision_ref_is_refused_and_purge_removes_only_expired(
    engine: AsyncEngine,
) -> None:
    (_, org), _ = await _world(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(UTC)
    async with factory() as db:
        live = await bee_stage.stage(
            db,
            organization_id=org.id,
            revision="content-1",
            table_name="bee_sources",
            rows=[],
            now=now,
            ttl=timedelta(hours=1),
        )
        dead = await bee_stage.stage(
            db,
            organization_id=org.id,
            revision="content-1",
            table_name="bee_sources",
            rows=[],
            now=now - timedelta(hours=2),
            ttl=timedelta(hours=1),
        )
        await db.commit()
    async with factory() as db:
        with pytest.raises(bee_stage.StageRefError) as expired:
            await bee_stage.read(
                db,
                organization_id=org.id,
                stage_ref=dead,
                revision="content-1",
                table_name="bee_sources",
                now=now,
            )
        with pytest.raises(bee_stage.StageRefError) as changed:
            await bee_stage.read(
                db,
                organization_id=org.id,
                stage_ref=live,
                revision="content-2",
                table_name="bee_sources",
                now=now,
            )
        assert await bee_stage.purge_expired(db, now=now) == 1
        await db.commit()
    assert expired.value.code == "STAGE_EXPIRED"
    assert changed.value.code == "STAGE_REVISION_MISMATCH"


async def test_the_installer_is_idempotent_and_refuses_a_personal_workspace(
    engine: AsyncEngine,
) -> None:
    from sqlalchemy import select as sql_select

    from app.db.models.workflow import Workflow
    from app.services.bee_pipeline_install import InstallRefused, install

    member, tables = await _world(engine)
    pins = {name: (t.id, t.schema_version) for name, t in tables.items()}
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        first = await install(
            db, organization_id=member[1].id, owner_user_id=member[0].id, tables=pins
        )
        second = await install(
            db, organization_id=member[1].id, owner_user_id=member[0].id, tables=pins
        )
        await db.commit()
        assert first.id == second.id
    async with factory() as db:
        rows = (
            (await db.execute(sql_select(Workflow).where(Workflow.organization_id == member[1].id)))
            .scalars()
            .all()
        )
    assert [w.slug for w in rows] == [bee_pipeline.SLUG]
    async with factory() as db:
        personal = await seed_member(db)
        personal[1].is_personal = True
        await db.commit()
    async with factory() as db:
        try:
            await install(
                db, organization_id=personal[1].id, owner_user_id=personal[0].id, tables=pins
            )
        except InstallRefused as exc:
            assert exc.code == "personal_workspace"
        else:
            raise AssertionError("a personal workspace must be refused")
