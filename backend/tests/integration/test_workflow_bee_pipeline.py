"""The BEE intake, promote and write steps, run through the real engine on Postgres (#245).

Each graph is published through the validator and driven by the dispatcher as a schedule
tick: the run input carries only the tick, and the intake claims the newest staged payload.
Staged rows live in `bee_stage_batches`, are written through `VirtualTableService`, and are
hard-deleted by the retention sweep once expired. Proved here: a planned export lands in its
tables with the pointer last; a rerun of the active revision writes no row; a refused
plan writes nothing; a payload for another organization or an expired batch fails the run; no persisted run input,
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
from app.db.models.user import User
from app.db.models.virtual_table import VirtualTableRecord
from app.db.models.workflow_run import NodeRun, WorkflowRun, WorkflowRunMode, WorkflowRunStatus
from app.schemas.virtual_table import ColumnInput, TableCreate
from app.services import bee_import as core
from app.services import bee_stage
from app.services.retention import RetentionService
from app.services.virtual_tables.facade import VirtualTableService
from app.workflows import bee_pipeline
from app.workflows.graph.model import WorkflowGraph
from app.workflows.nodes.bee_intake._handler import _PayloadShape, plan_candidate
from tests.integration.workflow_run_support import SeededRun, drive, seed_member, seed_run

pytestmark = pytest.mark.anyio

FIXTURE = Path(__file__).parents[1] / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"
DATA_TABLES = bee_pipeline.DATA_TABLES


def _fixture() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def _auth(member) -> AuthContext:
    return AuthContext(user_id=member[0].id, organization_id=member[1].id, role="owner")


async def _run_input(
    engine: AsyncEngine,
    auth: AuthContext,
    run_id: str,
    *,
    now: datetime | None = None,
    ttl=None,
    payload_revision: str | None = None,
) -> dict[str, Any]:
    """Stage the payload through the org-authorized ingress; the tick claims it as latest.

    `run_id` is a caller label only: since the schedule entry it is not carried in the run
    input or bound to any node, so it grants no replay identity. `payload_revision` restages
    the same synthetic export under a new content revision.
    """
    payload = _fixture()
    if payload_revision is not None:
        payload["catalog"]["content_revision"] = payload_revision
    factory = async_sessionmaker(engine, expire_on_commit=False)
    kwargs = {"now": now or datetime.now(UTC)}
    if ttl is not None:
        kwargs["ttl"] = ttl
    async with factory() as db:
        await bee_stage.stage_payload(db, auth, payload, **kwargs)
        await db.commit()
    return {"fired_at": CHECKED_AT, "input": {}}


async def _world(engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        member = await seed_member(db)
        auth = _auth(member)
        # The dispatcher gate is pinned to one org, even for these synthetic runs.
        monkeypatch.setenv("BETTY_BEE_ORGANIZATION_ID", str(auth.organization_id))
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


async def _seed_bee_run(
    engine: AsyncEngine,
    graph: WorkflowGraph,
    *,
    run_input: dict[str, Any],
    member: tuple[User, Organization],
) -> SeededRun:
    """Seed a BEE integration run as a schedule tick in the pinned org."""
    return await seed_run(
        engine,
        graph,
        run_input=run_input,
        triggered_by="schedule",
        member=member,
        mode=WorkflowRunMode.REAL,
    )


def _graph(tables: dict[str, Any], *, collect: bool = False):
    return bee_pipeline.build_graph(
        {
            name: (t.id, t.schema_version)
            for name, t in tables.items()
            if name in DATA_TABLES or name == "bee_sync_runs"
        },
        collect=collect,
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


async def test_a_planned_export_is_written_and_the_pointer_last(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    run_input = await _run_input(engine, _auth(member), "run-1")
    seeded = await _seed_bee_run(engine, _graph(tables), run_input=run_input, member=member)
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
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


async def test_nothing_persisted_for_the_run_holds_a_staged_row(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    run_input = await _run_input(engine, _auth(member), "run-1")
    seeded = await _seed_bee_run(engine, _graph(tables), run_input=run_input, member=member)
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
    assert set(run.input) == {"fired_at", "input"}
    persisted = await _persisted(engine, run.id)
    assert _sample_external_id() not in persisted
    assert '"catalog"' not in persisted and '"pages"' not in persisted


async def test_a_rerun_of_the_same_export_succeeds_and_writes_no_row(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    graph = _graph(tables)
    first = await drive(
        await _seed_bee_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-1"), member=member
        )
    )
    assert first.status == WorkflowRunStatus.SUCCEEDED.value, first.error
    before = {name: await _count(engine, tables[name].id) for name in DATA_TABLES}
    second = await drive(
        await _seed_bee_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-2"), member=member
        )
    )

    # The staged revision is already active: the check is recorded, the rows are left alone.
    assert second.status == WorkflowRunStatus.SUCCEEDED.value, second.error
    assert {name: await _count(engine, tables[name].id) for name in DATA_TABLES} == before
    assert await _pointer(engine, member, tables) == "content-1"


async def test_a_tick_collects_its_own_payload_and_a_failed_collection_writes_nothing(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services import official_statistics

    member, tables = await _world(engine, monkeypatch)
    graph = _graph(tables, collect=True)

    async def refused(now: datetime) -> official_statistics.Collection:
        raise official_statistics.CollectError("SOURCE_REFUSED", "SG:dos_population")

    async def collected(now: datetime) -> official_statistics.Collection:
        return official_statistics.Collection(_fixture(), 1, ())

    tick = {"fired_at": CHECKED_AT, "input": {}}
    monkeypatch.setattr(official_statistics, "collect", refused)
    failed = await drive(await _seed_bee_run(engine, graph, run_input=tick, member=member))
    assert failed.status != WorkflowRunStatus.SUCCEEDED.value
    assert [await _count(engine, tables[name].id) for name in DATA_TABLES] == [0, 0, 0]

    monkeypatch.setattr(official_statistics, "collect", collected)
    run = await drive(await _seed_bee_run(engine, graph, run_input=tick, member=member))
    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
    assert await _pointer(engine, member, tables) == "content-1"


async def test_a_refused_plan_completes_with_a_refused_promotion_and_writes_nothing(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    # The active pointer is moved to a revision the run was not planned against: promote refuses.
    graph = _with_literal(
        _graph(tables), definition_id="bee.promote", field="active_revision", value="content-0"
    )
    run = await drive(
        await _seed_bee_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-1"), member=member
        )
    )

    # Promote completes `refused`; the writers take `plan_status` as `ready` only, so the run stops
    # there and the pointer stays. The zero counts below are what proves nothing was written.
    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0


async def test_a_run_spoofing_the_winners_run_id_is_refused_and_keeps_the_pointer(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Replay identity is the engine's run, not the caller's `run_id` label. A second run planned
    before the winner (snapshot and promote reads staged as "") that copies the winner's `run_id`
    and reaches the pointer write after it has no run-log row of its own at content-1, so it is
    refused at the write and the pointer keeps the winner. Without the staged pre-winner reads,
    promote's already-active gate refuses the same rerun earlier (see the rerun test)."""
    member, tables = await _world(engine, monkeypatch)
    graph = _graph(tables)
    first = await drive(
        await _seed_bee_run(
            engine, graph, run_input=await _run_input(engine, _auth(member), "run-1"), member=member
        )
    )
    assert first.status == WorkflowRunStatus.SUCCEEDED.value, first.error
    assert await _pointer(engine, member, tables) == "content-1"
    before = {name: await _count(engine, tables[name].id) for name in DATA_TABLES}

    spoofed = _with_literal(graph, definition_id="bee.promote", field="planned_against", value="")
    spoofed = _with_literal(spoofed, definition_id="bee.promote", field="active_revision", value="")
    spoofed = _with_literal(
        spoofed, definition_id="bee.write_pointer", field="planned_against", value=""
    )
    second = await drive(
        await _seed_bee_run(
            engine,
            spoofed,
            run_input=await _run_input(engine, _auth(member), "run-1"),
            member=member,
        )
    )

    assert second.status != WorkflowRunStatus.SUCCEEDED.value
    assert "POINTER_REVISION_CHANGED" in json.dumps(second.error, default=str)
    assert await _pointer(engine, member, tables) == "content-1"
    assert {name: await _count(engine, tables[name].id) for name in DATA_TABLES} == before
    # No run log of its own was written: the pointer and the winner's log only.
    assert await _count(engine, tables["bee_sync_runs"].id) == 2


async def test_a_payload_staged_only_in_another_organization_fails_the_run(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    other = await _world(engine, monkeypatch)
    other_member = other[0]
    monkeypatch.setenv("BETTY_BEE_ORGANIZATION_ID", str(member[1].id))
    foreign = await _run_input(engine, _auth(other_member), "run-x")
    run = await drive(await _seed_bee_run(engine, _graph(tables), run_input=foreign, member=member))

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0
    assert "catalog" not in json.dumps(run.error or {}, default=str)


async def test_an_expired_payload_is_not_claimed_by_a_tick(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, tables = await _world(engine, monkeypatch)
    stale = await _run_input(
        engine,
        _auth(member),
        "run-1",
        now=datetime.now(UTC) - timedelta(hours=3),
        ttl=timedelta(hours=1),
    )
    run = await drive(await _seed_bee_run(engine, _graph(tables), run_input=stale, member=member))

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    for name in DATA_TABLES:
        assert await _count(engine, tables[name].id) == 0


async def test_the_retention_sweep_deletes_an_expired_batch_and_its_ref_stops_resolving(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, _ = await _world(engine, monkeypatch)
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
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import select as sql_select

    from app.db.models.workflow import Workflow
    from app.services.bee_pipeline_install import InstallRefused, install

    member, tables = await _world(engine, monkeypatch)
    pins = {name: (t.id, t.schema_version) for name, t in tables.items()}
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        first = await install(db, auth=_auth(member), tables=pins)
        second = await install(db, auth=_auth(member), tables=pins)
        await db.commit()
        assert first.id == second.id
    async with factory() as db:
        rows = (
            (await db.execute(sql_select(Workflow).where(Workflow.organization_id == member[1].id)))
            .scalars()
            .all()
        )
    assert [w.slug for w in rows] == [bee_pipeline.SLUG]
    # Published with its schedule on, in Singapore time; the second install cut
    # no new version.
    assert rows[0].status == "published"
    assert rows[0].settings.get("timezone") == "Asia/Singapore"
    assert rows[0].live_trigger == "trigger.schedule"
    assert rows[0].current_version_id is not None
    from app.db.models.workflow import WorkflowVersion

    async with factory() as db:
        versions = (
            (
                await db.execute(
                    sql_select(WorkflowVersion).where(WorkflowVersion.workflow_id == rows[0].id)
                )
            )
            .scalars()
            .all()
        )
    assert len(versions) == 1
    async with factory() as db:
        personal = await seed_member(db)
        org = await db.get(Organization, personal[1].id)
        org.is_personal = True
        await db.commit()
    async with factory() as db:
        try:
            await install(db, auth=_auth(personal), tables=pins)
        except InstallRefused as exc:
            assert exc.code == "personal_workspace"
        else:
            raise AssertionError("a personal workspace must be refused")


async def test_a_failed_write_keeps_the_previous_pointer(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first write is pointed at a batch of another table: it is refused, so nothing is written
    and the pointer written by an earlier run is left at its revision."""
    from app.services.virtual_tables.presentation import column_keyed

    member, tables = await _world(engine, monkeypatch)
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
        await _seed_bee_run(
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


def _with_literal(graph, *, definition_id: str, field: str, value: str):
    """The graph with one node's field bound to a literal, to stage a stale snapshot or a move."""
    from app.workflows.contracts.io import LiteralValue

    targets = {n.id for n in graph.nodes if n.definition_id == definition_id}
    bindings = tuple(
        b.model_copy(update={"source": LiteralValue(value=value)})
        if b.target_node_id in targets and b.target_field == field
        else b
        for b in graph.bindings
    )
    return graph.model_copy(update={"bindings": bindings})


async def _pointer(engine: AsyncEngine, member, tables) -> str:
    from app.services.bee_pointer import revision_of

    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        service = VirtualTableService(db)
        table = await service.describe_table(_auth(member), tables["bee_sync_runs"].id)
        return await revision_of(db, table=table, organization_id=member[1].id)


async def test_a_promotion_planned_against_a_moved_pointer_is_refused_and_writes_nothing(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first import moves the pointer to content-1. A run planned before it (snapshot "")
    reaches promotion afterwards and is refused: no data row is written, and the pointer keeps
    the winner. The snapshot is the read the graph takes before intake, staged here as a literal."""
    member, tables = await _world(engine, monkeypatch)
    first = await drive(
        await _seed_bee_run(
            engine,
            _graph(tables),
            run_input=await _run_input(engine, _auth(member), "run-winner"),
            member=member,
        )
    )
    assert first.status == WorkflowRunStatus.SUCCEEDED.value, first.error
    assert await _pointer(engine, member, tables) == "content-1"
    before = {name: await _count(engine, tables[name].id) for name in DATA_TABLES}

    stale = _with_literal(
        _graph(tables), definition_id="bee.promote", field="planned_against", value=""
    )
    stale = _with_literal(
        stale, definition_id="bee.write_pointer", field="planned_against", value=""
    )
    late = await drive(
        await _seed_bee_run(
            engine,
            stale,
            run_input=await _run_input(engine, _auth(member), "run-late"),
            member=member,
        )
    )

    assert late.status != WorkflowRunStatus.SUCCEEDED.value
    assert await _pointer(engine, member, tables) == "content-1"
    assert {name: await _count(engine, tables[name].id) for name in DATA_TABLES} == before


async def test_a_pointer_move_refused_at_the_write_keeps_the_pointer(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A concurrent move between plan and write: a new revision (content-2) was planned against
    content-1, the pointer is content-0 when the write runs, and the pointer is not this run's
    revision, so the write refuses and leaves content-0 where the other run put it. The intake
    must be a new revision: re-staging content-1 is refused earlier by promote's already-active
    gate and never reaches the pointer write."""
    from app.services.virtual_tables.presentation import column_keyed

    member, tables = await _world(engine, monkeypatch)
    first = await drive(
        await _seed_bee_run(
            engine,
            _graph(tables),
            run_input=await _run_input(engine, _auth(member), "run-winner"),
            member=member,
        )
    )
    assert first.status == WorkflowRunStatus.SUCCEEDED.value, first.error

    # The other run's move, committed after the plan and before this run's write.
    pointer_table = tables["bee_sync_runs"]
    moved_by_other = core._log_row(
        core.POINTER_ID,
        "active",
        "",
        {"revision": "content-0"},
        datetime.now(UTC),
        core.Export(
            export_id="export-0",
            exported_at=CHECKED_AT,
            permission_revision="perm-0",
            policy_version="1",
        ),
        "content-0",
    )
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        await VirtualTableService(db).upsert_record_cells(
            _auth(member),
            pointer_table.id,
            core.POINTER_ID,
            column_keyed(pointer_table, moved_by_other["values"]),
            operation_key="other-run-move",
        )
        await db.commit()

    moved = _with_literal(
        _graph(tables), definition_id="bee.promote", field="planned_against", value="content-1"
    )
    moved = _with_literal(
        moved, definition_id="bee.promote", field="active_revision", value="content-1"
    )
    moved = _with_literal(
        moved, definition_id="bee.write_pointer", field="planned_against", value="content-1"
    )
    refused = await drive(
        await _seed_bee_run(
            engine,
            moved,
            run_input=await _run_input(
                engine, _auth(member), "run-moved", payload_revision="content-2"
            ),
            member=member,
        )
    )

    assert refused.status != WorkflowRunStatus.SUCCEEDED.value
    assert "POINTER_REVISION_CHANGED" in json.dumps(refused.error, default=str)
    assert await _pointer(engine, member, tables) == "content-0"
    # No run log was written for the refused move: the pointer and the winner's log only.
    assert await _count(engine, tables["bee_sync_runs"].id) == 2


async def test_the_first_import_is_planned_against_the_empty_revision(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With no pointer yet, the snapshot reads "" and the first import still promotes."""
    member, tables = await _world(engine, monkeypatch)
    run = await drive(
        await _seed_bee_run(
            engine,
            _graph(tables),
            run_input=await _run_input(engine, _auth(member), "run-first"),
            member=member,
        )
    )

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
    assert await _pointer(engine, member, tables) == "content-1"


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
