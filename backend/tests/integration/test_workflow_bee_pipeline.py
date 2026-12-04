"""The BEE intake, promote and write steps, run through the real engine on Postgres (#245).

Each graph is published through the validator and driven by the dispatcher. The run input carries
only a staged payload ref. Staged rows live in `bee_stage_batches`, are written through
`VirtualTableService`, and are hard-deleted by the retention sweep once expired. Proved here: a planned
export lands in its tables with the pointer last; a rerun updates in place; a refused plan writes
nothing; a ref for another organization or an expired batch fails the run; no persisted run input,
output, error or node row holds a staged row; and the retention sweep deletes an expired batch.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.permissions import AuthContext
from app.db.models.organization import Organization
from app.db.models.virtual_table import VirtualTableRecord
from app.db.models.workflow_run import NodeRun, WorkflowRun, WorkflowRunStatus
from app.schemas.virtual_table import ColumnInput, TableCreate
from app.services import bee_import as core
from app.services import bee_stage
from app.services.retention import RetentionService
from app.services.virtual_tables.facade import VirtualTableService
from app.workflows import bee_pipeline
from app.workflows.nodes.bee_intake._handler import _PayloadShape, plan_candidate
from tests.integration.workflow_run_support import drive, seed_member, seed_run

pytestmark = pytest.mark.anyio

FIXTURE = Path(__file__).parents[1] / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"
DATA_TABLES = bee_pipeline.DATA_TABLES


def _fixture() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def _auth(member) -> AuthContext:
    return AuthContext(user_id=member[0].id, organization_id=member[1].id, role="owner")


async def _run_input(
    engine: AsyncEngine, auth: AuthContext, run_id: str, *, now: datetime | None = None, ttl=None
) -> dict[str, Any]:
    """Stage the payload through the org-authorized ingress. The run input carries only its ref."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    kwargs = {"now": now or datetime.now(UTC)}
    if ttl is not None:
        kwargs["ttl"] = ttl
    async with factory() as db:
        ref = await bee_stage.stage_payload(db, auth, _fixture(), **kwargs)
        await db.commit()
    return {"payload_ref": str(ref), "checked_at": CHECKED_AT, "run_id": run_id}


async def _world(engine: AsyncEngine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        member = await seed_member(db)
        auth = _auth(member)
        cfg = core.load_config(core.DEFAULT_SPEC)
        service = VirtualTableService(db)
        tables: dict[str, Any] = {}
        for spec in cfg.tables:
            if spec.dataset is None and spec.name != "bee_sync_runs":
                continue
            columns = [ColumnInput(label=n, type=t) for n, t in spec.columns(cfg.provenance)]
            tables[spec.name] = await service.create_table(
                auth, TableCreate(name=spec.name, columns=columns)
            )
        await db.commit()
    return member, tables


def _graph(tables: dict[str, Any]):
    return bee_pipeline.build_graph(
        {
            name: (t.id, t.schema_version)
            for name, t in tables.items()
            if name in DATA_TABLES or name == "bee_sync_runs"
        }
    )


def _sample_external_id() -> str:
    data = _fixture()
    planned = plan_candidate(
        _PayloadShape(catalog=data["catalog"], pages=data["pages"]),
        datetime.fromisoformat(CHECKED_AT),
    )
    assert isinstance(planned, core.Candidate)
    return planned.tables["bee_sources"].rows[0]["external_id"]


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


async def _persisted(engine: AsyncEngine, run_id: uuid.UUID) -> str:
    """Every persisted value for one run: its input, output, error and each node row, as text."""
    async with async_sessionmaker(engine)() as db:
        run = await db.get(WorkflowRun, run_id)
        nodes = (
            (await db.execute(select(NodeRun).where(NodeRun.workflow_run_id == run_id)))
            .scalars()
            .all()
        )
        dumped = [{c.name: getattr(run, c.name) for c in WorkflowRun.__table__.columns}]
        dumped += [{c.name: getattr(n, c.name) for c in NodeRun.__table__.columns} for n in nodes]
        return json.dumps(dumped, default=str)


async def test_a_planned_export_is_written_and_the_pointer_last(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    run_input = await _run_input(engine, _auth(member), "run-1")
    seeded = await seed_run(engine, _graph(tables), run_input=run_input, member=member)
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    expected = plan_candidate(
        _PayloadShape(catalog=_fixture()["catalog"], pages=_fixture()["pages"]),
        datetime.fromisoformat(CHECKED_AT),
    )
    assert isinstance(expected, core.Candidate)
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == len(expected.tables[name].rows)
    assert await _count(engine, tables["bee_sync_runs"].id) == 2  # the pointer and this run's log
    assert run.output is not None
    assert run.output["structured"]["pointer"] == "content-1"


async def test_nothing_persisted_for_the_run_holds_a_staged_row(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    run_input = await _run_input(engine, _auth(member), "run-1")
    seeded = await seed_run(engine, _graph(tables), run_input=run_input, member=member)
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert set(run.input) == {"payload_ref", "checked_at", "run_id"}
    persisted = await _persisted(engine, run.id)
    assert _sample_external_id() not in persisted
    assert '"catalog"' not in persisted and '"pages"' not in persisted


async def test_a_rerun_of_the_same_export_updates_in_place(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    graph = _graph(tables)
    first = await drive(
        await seed_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-1"), member=member
        )
    )
    assert first.status == WorkflowRunStatus.SUCCEEDED.value
    before = {name: await _count(engine, tables[name].id) for name in DATA_TABLES}
    second = await drive(
        await seed_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-2"), member=member
        )
    )

    assert second.status == WorkflowRunStatus.SUCCEEDED.value
    assert {name: await _count(engine, tables[name].id) for name in DATA_TABLES} == before


async def test_a_refused_plan_fails_the_run_and_writes_nothing(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    graph = _graph(tables)
    promote = next(n for n in graph.nodes if n.definition_id == "bee.promote")
    graph = graph.model_copy(
        update={
            "bindings": tuple(
                b.model_copy(update={"source": b.source.model_copy(update={"value": "content-0"})})
                if b.target_node_id == promote.id and b.target_field == "active_revision"
                else b
                for b in graph.bindings
            )
        }
    )
    run = await drive(
        await seed_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-1"), member=member
        )
    )

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0


async def test_a_ref_from_another_organization_fails_the_run(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    other = await _world(engine)
    other_member = other[0]
    foreign = await _run_input(engine, _auth(other_member), "run-x")
    run = await drive(await seed_run(engine, _graph(tables), run_input=foreign, member=member))

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0
    assert "catalog" not in json.dumps(run.error or {}, default=str)


async def test_an_expired_ref_fails_the_run(engine: AsyncEngine) -> None:
    member, tables = await _world(engine)
    stale = await _run_input(
        engine,
        _auth(member),
        "run-1",
        now=datetime.now(UTC) - timedelta(hours=3),
        ttl=timedelta(hours=1),
    )
    run = await drive(await seed_run(engine, _graph(tables), run_input=stale, member=member))

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0


async def test_the_retention_sweep_deletes_an_expired_batch_and_its_ref_stops_resolving(
    engine: AsyncEngine,
) -> None:
    member, _ = await _world(engine)
    auth = _auth(member)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(UTC)
    async with factory() as db:
        ref = await bee_stage.stage_payload(
            db, auth, _fixture(), now=now - timedelta(hours=3), ttl=timedelta(hours=1)
        )
        await db.commit()
    async with factory() as db:
        results = await RetentionService(db).sweep(now=now, commit_each=True)
    org_result = next(r for r in results if r.organization_id == member[1].id)
    assert org_result.removed.get("bee_stage") == 1
    async with factory() as db:
        with pytest.raises(bee_stage.StageRefError) as gone:
            await bee_stage.read_payload(db, organization_id=member[1].id, stage_ref=ref, now=now)
    assert gone.value.code == "STAGE_NOT_FOUND"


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
        org = await db.get(Organization, personal[1].id)
        org.is_personal = True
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


async def test_a_failed_write_keeps_the_previous_pointer(engine: AsyncEngine) -> None:
    """The first write is pointed at a batch of another table: it is refused, so nothing is written
    and the pointer written by an earlier run is left at its revision."""
    from app.services.virtual_tables.presentation import column_keyed

    member, tables = await _world(engine)
    auth = _auth(member)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(UTC)
    old_export = core.Export(
        export_id="export-0",
        exported_at=CHECKED_AT,
        permission_revision="perm-0",
        policy_version="1",
    )
    pointer_table = tables["bee_sync_runs"]
    old = core._log_row(
        core.POINTER_ID, "active", "", {"revision": "content-0"}, now, old_export, "content-0"
    )
    async with factory() as db:
        await VirtualTableService(db).upsert_record_cells(
            auth,
            pointer_table.id,
            core.POINTER_ID,
            column_keyed(pointer_table, old["values"]),
            operation_key="seed-old-pointer",
        )
        await db.commit()

    graph = _graph(tables)
    first_writer = next(
        n
        for n in graph.nodes
        if n.definition_id == "bee.write_table" and n.config.get("spec_table") == "bee_sources"
    )
    broken = first_writer.model_copy(
        update={"config": {**first_writer.config, "spec_table": "bee_observations"}}
    )
    graph = graph.model_copy(
        update={"nodes": tuple(broken if n.id == first_writer.id else n for n in graph.nodes)}
    )
    run = await drive(
        await seed_run(
            engine, graph, run_input=await _run_input(engine, auth, "run-1"), member=member
        )
    )

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0
    async with async_sessionmaker(engine)() as db:
        pointers = (
            (
                await db.execute(
                    select(VirtualTableRecord).where(
                        VirtualTableRecord.table_id == pointer_table.id,
                        VirtualTableRecord.external_id == core.POINTER_ID,
                    )
                )
            )
            .scalars()
            .all()
        )
    assert len(pointers) == 1
    assert pointers[0].revision == 1  # no later write landed on the pointer
