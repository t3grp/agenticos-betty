"""`betty.research.publish`: the server-side research publication step (#222).

The step takes no rows from the graph. It loads them itself, from a table pinned in its config, as
the run's principal and in the current organization (with_service). Mode selects the work:
- "findings": load observations, validate them through the guard, corroborate, verify server-side,
  and return the storable findings;
- "briefs": load stored findings, cite only verified, passing, valued ones, and return the storable brief.
A read that hits the page limit fails closed (no partial batch is ever published). A guard error
fails the step, so no write or notification runs downstream.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.virtual_table import RecordQuery, RecordSort
from app.services import betty_research_guard as guard
from app.services import betty_research_publish as publication
from app.services.virtual_tables.facade import VirtualTableService
from app.core.permissions import AuthContext
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes._tables import TABLE_FIELD, not_configured, record_output, with_service

PAGE = 100


class ResearchPublishConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    mode: Literal["findings", "briefs"]
    table: TableIORef = TABLE_FIELD


class ResearchPublishInput(BaseModel):
    """Empty on purpose: the step never takes rows from the graph."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchPublishOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rows: list[dict] = Field(default_factory=list)


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, ResearchPublishConfig) or not isinstance(node_input, ResearchPublishInput):
        return not_configured("This step needs a mode and a research table")

    async def work(service: VirtualTableService, auth: AuthContext) -> NodeResult:
        table = await service.describe_table(auth, config.table.table_id)
        page = await service.list_records(auth, table.id, RecordQuery(
            filters=[], sort=RecordSort(), skip=0, limit=PAGE))
        if page.has_more:
            return Failed(error=WorkflowError(code="RESEARCH_BATCH_TOO_LARGE",
                                              message="More rows than one publication batch holds"))
        rows = [dict(record_output(table, record).fields) for record in page.items]
        try:
            if config.mode == "findings":
                stored = publication.publish_findings(rows)
            else:
                stored = publication.publish_briefs(rows)
        except guard.ResearchGuardError as exc:
            return Failed(error=WorkflowError(code=exc.code, message=exc.message))
        return Completed[ResearchPublishOutput](output=ResearchPublishOutput(rows=stored))

    return await with_service(work)
