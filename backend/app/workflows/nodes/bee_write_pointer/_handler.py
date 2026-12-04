"""`bee.write_pointer`: record the run log and move the active-revision pointer, last.

It runs only after every `bee.write_table` for the run, and it writes the same two rows the
importer writes: the run log, then the pointer. Rows are built by the importer's own row builder, and
the write goes through `VirtualTableService` with keys derived from the step's idempotency key.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services import bee_import as core
from app.services.virtual_tables.presentation import column_keyed
from app.services.virtual_tables.receipts import derived_operation_key
from app.services.workflow_execution import context
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes._tables import TABLE_FIELD, check_table, not_configured, with_service
from app.workflows.nodes.bee_intake._handler import BeeIntakeOutput


class BeeWritePointerConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: TableIORef = TABLE_FIELD


class BeeWritePointerInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    # Bound to the promote step's status: a refused plan fails this step's input, so the pointer stays.
    plan_status: Literal["ready"]
    intake: BeeIntakeOutput
    run_id: str = Field(min_length=1, max_length=64)
    now: str = Field(min_length=1)


class BeeWritePointerOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    pointer: str
    created: int
    existing: int


async def check_resources(db, ctx, config: BaseModel) -> list[tuple[str, str]]:
    if not isinstance(config, BeeWritePointerConfig):
        return []
    return await check_table(db, ctx, config.table, writes=True)


def _clock(value: str) -> datetime | None:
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
        f"run-{node_input.run_id}", "promoted", "", intake.counts, now, export, intake.revision
    )
    pointer_row = core._log_row(
        core.POINTER_ID, "active", "", {"revision": intake.revision}, now, export, intake.revision
    )
    run = context.current()

    async def work(service, auth):
        table = await service.describe_table(auth, config.table.table_id)
        created = existing = 0
        for row in (run_row, pointer_row):
            values = column_keyed(table, row["values"])
            key = derived_operation_key("workflow", f"{run.idempotency_key}|{row['external_id']}")
            written = await service.upsert_record_cells(
                auth, table.id, row["external_id"], values, operation_key=key
            )
            if written.created:
                created += 1
            else:
                existing += 1
        return Completed[BeeWritePointerOutput](
            output=BeeWritePointerOutput(
                pointer=intake.revision, created=created, existing=existing
            )
        )

    return await with_service(work)
