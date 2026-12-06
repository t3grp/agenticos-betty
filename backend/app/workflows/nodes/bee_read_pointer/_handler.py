"""`bee.read_pointer`: the active revision of the BEE sync table, read now and written nowhere.

The graph reads it twice: before the intake, to take the revision the run is planned against, and
again before the promotion, to check that nothing moved in between. `after` only orders the read.
"""

from pydantic import BaseModel, ConfigDict, Field

from app.core.exceptions import AppException
from app.db.session import get_worker_db_context
from app.services import bee_pointer
from app.services.virtual_tables.facade import VirtualTableService
from app.services.workflow_execution import context
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, NodeResult
from app.workflows.nodes._tables import TABLE_FIELD, check_table, not_configured, refused


class BeeReadPointerConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    table: TableIORef = TABLE_FIELD


class BeeReadPointerInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    after: str = Field(max_length=128, description="The step this read follows; ordering only")


class BeeReadPointerOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    revision: str


async def check_resources(db, ctx, config: BaseModel) -> list[tuple[str, str]]:
    if not isinstance(config, BeeReadPointerConfig):
        return []
    return await check_table(db, ctx, config.table, writes=False)


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, BeeReadPointerConfig) or not isinstance(
        node_input, BeeReadPointerInput
    ):
        return not_configured("This step needs a table")
    auth = context.current().auth
    try:
        async with get_worker_db_context() as db:
            table = await VirtualTableService(db).describe_table(auth, config.table.table_id)
            revision = await bee_pointer.revision_of(
                db, table=table, organization_id=auth.organization_id
            )
    except AppException as exc:
        return refused(exc)
    return Completed[BeeReadPointerOutput](output=BeeReadPointerOutput(revision=revision))
