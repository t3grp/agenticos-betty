"""`bee.write_pointer`: record the run log and move the active-revision pointer, last.

It runs only after every `bee.write_table` for the run. In one transaction it locks the table,
reads the pointer, and refuses unless the pointer still holds the revision the run was planned
against. Only then does it write the run log and the pointer, through `VirtualTableService` with
keys derived from the step's idempotency key. A refused move leaves the pointer where it was.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.exceptions import AppException
from app.db.session import get_worker_db_context
from app.services import bee_import as core
from app.services import bee_pointer
from app.services.virtual_tables.facade import VirtualTableService
from app.services.virtual_tables.presentation import UnknownColumnError, column_keyed
from app.services.virtual_tables.receipts import derived_operation_key
from app.services.workflow_execution import context
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes._tables import (
    TABLE_FIELD,
    check_table,
    not_configured,
    refused,
    unknown_column,
)
from app.workflows.nodes.bee_intake._handler import BeeIntakeOutput


class BeeWritePointerConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: TableIORef = TABLE_FIELD


class BeeWritePointerInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    # Bound to the promote step's status: a refused plan fails this step's input, so the pointer stays.
    # An unchanged plan keeps the revision and records that it was checked again.
    plan_status: Literal["ready", "unchanged"]
    intake: BeeIntakeOutput
    run_id: str = Field(default="", max_length=64)
    now: datetime | str
    # The revision the pointer held when this run was planned; "" before the first import.
    planned_against: str = Field(max_length=128)


class BeeWritePointerOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    pointer: str
    created: int
    existing: int


async def check_resources(db, ctx, config: BaseModel) -> list[tuple[str, str]]:
    if not isinstance(config, BeeWritePointerConfig):
        return []
    return await check_table(db, ctx, config.table, writes=True)


def _clock(value: datetime | str) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, BeeWritePointerConfig) or not isinstance(
        node_input, BeeWritePointerInput
    ):
        return not_configured("This step needs a table and a planned intake")
    intake = node_input.intake
    if intake.status != "planned" or intake.export is None or not intake.revision:
        return Failed(
            error=WorkflowError(code="POINTER_NOT_PLANNED", message="The intake was not planned")
        )
    now = _clock(node_input.now)
    if now is None:
        return Failed(
            error=WorkflowError(code="BEE_POINTER_BAD_CLOCK", message="now needs a timezone")
        )
    export = core.Export(
        export_id=intake.export.export_id,
        exported_at=intake.export.exported_at,
        permission_revision=intake.export.permission_revision,
        policy_version=intake.export.policy_version,
    )
    run_row = core._log_row(
        bee_pointer.run_log_external_id(context.current().workflow_run_id),
        "promoted" if node_input.plan_status == "ready" else "unchanged",
        "",
        intake.counts,
        now,
        export,
        intake.revision,
    )
    pointer_row = core._log_row(
        core.POINTER_ID, "active", "", {"revision": intake.revision}, now, export, intake.revision
    )
    run = context.current()
    auth = run.auth
    try:
        async with get_worker_db_context() as db:
            service = VirtualTableService(db)
            table = await service.describe_table(auth, config.table.table_id)
            # The table lock serialises pointer moves: the read below and the writes after it
            # see one another's commits, so a concurrent promotion cannot also pass this check.
            await bee_pointer.lock_table(
                db, table_id=table.id, organization_id=auth.organization_id
            )
            current = await bee_pointer.revision_of(
                db, table=table, organization_id=auth.organization_id
            )
            # Equal to the plan is the normal path. A pointer already at this run's revision is a
            # replay only when this run's own run-log row is there too; another run that targets the
            # same content does not write that row, so it is refused like any other move.
            replay = current == intake.revision and await bee_pointer.run_logged_at(
                db,
                table=table,
                organization_id=auth.organization_id,
                workflow_run_id=run.workflow_run_id,
                revision=intake.revision,
            )
            if current != node_input.planned_against and not replay:
                return Failed(
                    error=WorkflowError(
                        code="POINTER_REVISION_CHANGED",
                        message="The active revision changed during this run; the pointer was kept",
                    )
                )
            created = existing = 0
            for row in (run_row, pointer_row):
                values = column_keyed(table, row["values"])
                key = derived_operation_key(
                    "workflow", f"{run.idempotency_key}|{row['external_id']}"
                )
                written = await service.upsert_record_cells(
                    auth, table.id, row["external_id"], values, operation_key=key
                )
                if written.created:
                    created += 1
                else:
                    existing += 1
    except UnknownColumnError as unknown:
        return unknown_column(unknown)
    except AppException as exc:
        return refused(exc)
    return Completed[BeeWritePointerOutput](
        output=BeeWritePointerOutput(pointer=intake.revision, created=created, existing=existing)
    )
