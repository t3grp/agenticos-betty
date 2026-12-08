"""Pointer replay ownership at the handler-commit / workflow-settle boundary (#245)."""

import json
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.permissions import AuthContext
from app.db.models.virtual_table import VirtualTableReceipt, VirtualTableRecord
from app.db.models.workflow_run import (
    DispatchOutbox,
    DispatchOutboxStatus,
    NodeAttempt,
    NodeAttemptStatus,
    NodeRun,
    WorkflowRunStatus,
)
from app.services import bee_pointer
from app.services.virtual_tables.facade import VirtualTableService
from app.services.workflow_execution import dispatcher
from app.services.workflow_execution.reconciler import WorkflowReconcilerService
from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.bee_write_pointer._handler import (
    BeeWritePointerConfig,
    BeeWritePointerInput,
)
from tests.integration.test_workflow_bee_pipeline import _graph, _run_input, _seed_bee_run, _world
from tests.integration.workflow_run_support import (
    SeededRun,
    drive,
    settle,
    start_attempt,
    tick,
)

pytestmark = pytest.mark.anyio


@dataclass(frozen=True)
class PointerState:
    records: tuple[tuple[str, int, str], ...]
    receipts: tuple[tuple[str, str, str], ...]


async def _ready_pointer(seeded: SeededRun) -> dispatcher.BegunAttempt:
    """Run the real pipeline up to the pointer, leaving its outcome unpersisted."""
    pointer_id = next(n.id for n in seeded.graph.nodes if n.definition_id == "bee.write_pointer")
    for _ in range(len(seeded.graph.nodes)):
        async with seeded.factory() as db:
            node = (
                await db.execute(
                    select(NodeRun)
                    .join(DispatchOutbox, DispatchOutbox.node_run_id == NodeRun.id)
                    .where(
                        NodeRun.workflow_run_id == seeded.run.id,
                        DispatchOutbox.status == DispatchOutboxStatus.PENDING.value,
                    )
                )
            ).scalar_one_or_none()
        if node is None:
            run = await drive(seeded)
            raise AssertionError(
                "The pipeline stopped before queuing its pointer write "
                f"(status={run.status}, error={run.error})"
            )
        if node.node_instance_id == pointer_id:
            return await start_attempt(seeded, node.id)
        await tick(seeded, node.id)
    raise AssertionError("The pipeline never queued its pointer write")


async def _seed_pointer(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> tuple[SeededRun, dispatcher.BegunAttempt]:
    member, tables = await _world(engine, monkeypatch)
    seeded = await _seed_bee_run(
        engine,
        _graph(tables),
        run_input=await _run_input(
            engine,
            AuthContext(user_id=member[0].id, organization_id=member[1].id, role="owner"),
            "winner",
        ),
        member=member,
    )
    return seeded, await _ready_pointer(seeded)


def _table_id(begun: dispatcher.BegunAttempt) -> UUID:
    assert isinstance(begun.handler_config, BeeWritePointerConfig)
    return begun.handler_config.table.table_id


async def _state(seeded: SeededRun, table_id: UUID) -> PointerState:
    """Read committed rows and receipts on a separate connection from the handler."""
    async with seeded.factory() as db:
        records = (
            await db.execute(
                select(VirtualTableRecord)
                .where(VirtualTableRecord.table_id == table_id)
                .order_by(VirtualTableRecord.id)
            )
        ).scalars()
        receipts = (
            await db.execute(
                select(VirtualTableReceipt)
                .where(VirtualTableReceipt.organization_id == seeded.org.id)
                .order_by(VirtualTableReceipt.operation_key)
            )
        ).scalars()
        return PointerState(
            records=tuple(
                (str(row.id), row.revision, json.dumps(row.values, sort_keys=True))
                for row in records
            ),
            receipts=tuple(
                (row.operation_key, row.payload_hash, json.dumps(row.outcome, sort_keys=True))
                for row in receipts
            ),
        )


async def _revision(seeded: SeededRun, table_id: UUID) -> str:
    async with seeded.factory() as db:
        table = await VirtualTableService(db).describe_table(seeded.ctx, table_id)
        return await bee_pointer.revision_of(db, table=table, organization_id=seeded.org.id)


async def test_an_orphan_replays_its_committed_pointer_before_its_outcome_was_saved(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    seeded, begun = await _seed_pointer(engine, monkeypatch)
    first = await dispatcher.call_handler(begun)
    assert isinstance(first.result, Completed)
    assert await _revision(seeded, _table_id(begun)) == "content-1"
    committed = await _state(seeded, _table_id(begun))

    # Lose the worker after its private transaction committed, before dispatcher.settle.
    async with seeded.factory() as db:
        attempt = await db.get(NodeAttempt, begun.attempt_id)
        assert attempt is not None
        assert attempt.status == NodeAttemptStatus.IN_FLIGHT.value
        assert attempt.result is None
        await db.execute(
            update(DispatchOutbox)
            .where(DispatchOutbox.node_run_id == begun.node_run_id)
            .values(lease_expires_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        await db.commit()
    async with seeded.factory() as db:
        assert await WorkflowReconcilerService(db).resolve_orphaned_attempts() == 1
        await db.execute(
            update(DispatchOutbox)
            .where(
                DispatchOutbox.node_run_id == begun.node_run_id,
                DispatchOutbox.status == DispatchOutboxStatus.PENDING.value,
            )
            .values(available_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        await db.commit()

    retry = await start_attempt(seeded, begun.node_run_id)
    assert retry.attempt_no == 2
    assert retry.dispatch_context.idempotency_key == begun.dispatch_context.idempotency_key
    replay = await dispatcher.call_handler(retry)
    assert isinstance(replay.result, Completed)
    assert replay.result == first.result
    assert await _state(seeded, _table_id(begun)) == committed
    await settle(seeded, retry, replay)
    run = await drive(seeded)
    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error


async def test_a_competing_same_revision_operation_cannot_claim_the_winners_replay(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    seeded, winner = await _seed_pointer(engine, monkeypatch)
    contender = await _seed_bee_run(
        engine,
        seeded.graph,
        run_input=await _run_input(engine, seeded.ctx, "contender"),
        member=(seeded.principal, seeded.org),
    )
    competing = await _ready_pointer(contender)
    assert isinstance(competing.handler_input, BeeWritePointerInput)
    assert competing.handler_input.planned_against == ""
    assert competing.dispatch_context.idempotency_key != winner.dispatch_context.idempotency_key

    assert isinstance((await dispatcher.call_handler(winner)).result, Completed)
    committed = await _state(seeded, _table_id(winner))
    refused = await dispatcher.call_handler(competing)

    assert isinstance(refused.result, Failed)
    assert refused.result.error.code == "POINTER_REVISION_CHANGED"
    assert await _state(seeded, _table_id(winner)) == committed
    assert await _revision(seeded, _table_id(winner)) == "content-1"


async def test_a_matching_revision_does_not_skip_replay_payload_validation(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    seeded, begun = await _seed_pointer(engine, monkeypatch)
    assert isinstance((await dispatcher.call_handler(begun)).result, Completed)
    committed = await _state(seeded, _table_id(begun))
    assert isinstance(begun.handler_input, BeeWritePointerInput)
    changed = replace(
        begun,
        handler_input=begun.handler_input.model_copy(update={"now": "2026-12-01T00:01:00+00:00"}),
    )

    refused = await dispatcher.call_handler(changed)

    assert isinstance(refused.result, Failed)
    assert refused.result.error.code == "IDEMPOTENCY_KEY_REUSED"
    assert await _state(seeded, _table_id(begun)) == committed


async def test_a_replay_cannot_replace_an_unrelated_committed_pointer_winner(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    seeded, begun = await _seed_pointer(engine, monkeypatch)
    assert isinstance((await dispatcher.call_handler(begun)).result, Completed)
    table_id = _table_id(begun)
    async with seeded.factory() as db:
        service = VirtualTableService(db)
        table = await service.describe_table(seeded.ctx, table_id)
        pointer = (
            await db.execute(
                select(VirtualTableRecord).where(
                    VirtualTableRecord.table_id == table_id,
                    VirtualTableRecord.external_id == bee_pointer.POINTER_ID,
                )
            )
        ).scalar_one()
        revision_column = next(c for c in table.columns if c.label == bee_pointer.REVISION_LABEL)
        await service.upsert_record_cells(
            seeded.ctx,
            table_id,
            bee_pointer.POINTER_ID,
            {**pointer.values, str(revision_column.id): "content-other"},
            operation_key="unrelated-pointer-winner",
        )
        await db.commit()
    committed = await _state(seeded, table_id)

    refused = await dispatcher.call_handler(begun)

    assert isinstance(refused.result, Failed)
    assert refused.result.error.code == "POINTER_REVISION_CHANGED"
    assert await _state(seeded, table_id) == committed
    assert await _revision(seeded, table_id) == "content-other"


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
