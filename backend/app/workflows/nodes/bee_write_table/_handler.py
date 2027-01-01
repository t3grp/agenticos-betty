"""`bee.write_table`: upsert one staged BEE batch into its pinned table, row by row.

The rows come from the staged batch named by the ref, which must be this organization's, this
revision and not expired. Each row is written through `VirtualTableService` with an operation key
derived from the step's idempotency key and the row's external id, so a retried step replays rather
than repeats. Only counts leave this node.
"""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services.virtual_tables.presentation import column_keyed
from app.services.virtual_tables.receipts import derived_operation_key
from app.services.workflow_execution import context
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes._tables import TABLE_FIELD, check_table, not_configured, with_service


class BeeWriteTableConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: TableIORef = TABLE_FIELD
    spec_table: str = Field(
        min_length=1, max_length=64, description="The importer table this step writes"
    )


class BeeWriteTableInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    # Bound to the promote step's status: a refused plan fails this step's input, so nothing is written.
    # An unchanged plan has its rows in the table already, so the step writes none.
    plan_status: Literal["ready", "unchanged"]
    stage_ref: str = Field(min_length=1, max_length=64)
    revision: str = Field(min_length=1, max_length=128)
    checked_at: datetime | str


class BeeWriteTableOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: str
    created: int
    existing: int


async def check_resources(db, ctx, config: BaseModel) -> list[tuple[str, str]]:
    if not isinstance(config, BeeWriteTableConfig):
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
    """Write each staged row into the pinned table and report the counts."""
    if not isinstance(config, BeeWriteTableConfig) or not isinstance(
        node_input, BeeWriteTableInput
    ):
        return not_configured("This step needs a table, a spec table and a staged batch")
    now = _clock(node_input.checked_at)
    if now is None:
        return Failed(
            error=WorkflowError(code="BEE_WRITE_BAD_CLOCK", message="checked_at needs a timezone")
        )
    if node_input.plan_status == "unchanged":
        return Completed[BeeWriteTableOutput](
            output=BeeWriteTableOutput(table=config.spec_table, created=0, existing=0)
        )
    run = context.current()
    try:
        ref = UUID(node_input.stage_ref)
    except ValueError:
        return Failed(
            error=WorkflowError(code="STAGE_NOT_FOUND", message="The staged batch is not found")
        )
    async with get_worker_db_context() as db:
        try:
            rows = await bee_stage.read(
                db,
                organization_id=run.auth.organization_id,
                stage_ref=ref,
                revision=node_input.revision,
                table_name=config.spec_table,
                now=datetime.now(UTC),
            )
        except bee_stage.StageRefError as exc:
            return Failed(
                error=WorkflowError(code=exc.code, message="The staged batch cannot be read")
            )

    async def work(service, auth):
        table = await service.describe_table(auth, config.table.table_id)
        created = existing = 0
        for row in rows:
            values = column_keyed(table, row["values"])
            key = derived_operation_key("workflow", f"{run.idempotency_key}|{row['external_id']}")
            written = await service.upsert_record_cells(
                auth, table.id, row["external_id"], values, operation_key=key
            )
            if written.created:
                created += 1
            else:
                existing += 1
        return Completed[BeeWriteTableOutput](
            output=BeeWriteTableOutput(table=config.spec_table, created=created, existing=existing)
        )

    return await with_service(work)
