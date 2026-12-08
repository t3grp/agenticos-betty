"""`betty.research.publish`: the server-side research publication step (#222).

The step loads its own rows and never accepts rows from the graph. Brief mode accepts only the
server-issued fingerprint of findings reviewed earlier in the run. Both tables are named in its
config and checked against the research contract (app/services/betty_research_schema.py) before any
row is read, in the run's organization (with_service). Mode selects the output:
- "findings": the rows to write for findings, revocations first (stale findings disputed before any
  replacement);
- "briefs": the storable brief, citing only findings this step recomputes and the table holds.
Reads page through both tables up to a hard batch limit. Exceeding it, or a guard or schema
refusal, fails the step so nothing downstream runs.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.permissions import AuthContext
from app.schemas.virtual_table import RecordQuery, RecordSort
from app.services import betty_research_authors as authors
from app.services import betty_research_guard as guard
from app.services import betty_research_publish as publication
from app.services import betty_research_schema as contract
from app.services.virtual_tables.facade import VirtualTableService
from app.workflows.contracts.io import TableIORef
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError
from app.workflows.nodes._tables import TABLE_FIELD, not_configured, record_output, with_service

PAGE = 100
MAX_BATCH_ROWS = 10_000


class ResearchPublishConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    mode: Literal["findings", "briefs"]
    table: TableIORef = TABLE_FIELD
    findings_table: TableIORef


class ResearchPublishInput(BaseModel):
    """Brief mode accepts a server-issued snapshot fingerprint, never graph-supplied rows."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    review_fingerprint: str | None = Field(
        default=None,
        min_length=64,
        max_length=64,
        pattern=r"^[0-9a-f]{64}$",
    )


class ResearchPublishOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rows: list[dict] = Field(default_factory=list)
    review_fingerprint: str | None = None


def _schema_refusals(slot: str, table) -> list[str]:
    columns = [
        {
            "label": c.label,
            "type": c.type,
            "archived": c.archived,
            "options": [o.label for o in c.options],
        }
        for c in table.columns
    ]
    return contract.schema_problems(
        slot, name=table.name, visibility=table.visibility, columns=columns
    )


class _Refused(Exception):
    """Carries a fixed code and reason. Never the record: no IDs or values reach the failure message."""

    def __init__(self, code: str, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


def _author_view(record) -> dict:
    """The writer metadata of a record, read BEFORE record_output drops it."""

    def source(value) -> dict | None:
        return None if value is None else {"id": value.id}

    return {
        "created_by": record.created_by,
        "updated_by": record.updated_by,
        "created_source": source(record.created_source),
        "updated_source": source(record.updated_source),
    }


async def _load_all(
    service: VirtualTableService, auth: AuthContext, table, approved: authors.Approved | None
) -> list[dict] | None:
    """Every row up to the batch ceiling, or None if it cannot be loaded safely."""
    rows = []
    after_cursor: tuple[datetime, UUID] | None = None
    while True:
        page = await service.list_records(
            auth,
            table.id,
            RecordQuery(filters=[], sort=RecordSort(), skip=0, limit=PAGE),
            after_cursor=after_cursor,
        )
        if len(rows) + len(page.items) > MAX_BATCH_ROWS:
            return None
        for record in page.items:
            if approved is not None:
                refusal = authors.author_refusal(_author_view(record), approved)
                if refusal is not None:
                    raise _Refused("RESEARCH_UNTRUSTED_AUTHOR", refusal)
            rows.append(dict(record_output(table, record).fields))
        if not page.has_more:
            return rows
        if not page.items or len(rows) >= MAX_BATCH_ROWS:
            return None
        last = page.items[-1]
        after_cursor = (last.created_at, last.id)


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(config, ResearchPublishConfig) or not isinstance(
        node_input, ResearchPublishInput
    ):
        return not_configured("This step needs a mode, an observations table and a findings table")
    review_fingerprint = node_input.review_fingerprint
    if config.mode == "briefs" and review_fingerprint is None:
        return Failed(
            error=WorkflowError(
                code="RESEARCH_REVIEW_SNAPSHOT_REQUIRED",
                message="A server-reviewed findings snapshot is required before brief publication",
            )
        )

    async def work(service: VirtualTableService, auth: AuthContext) -> NodeResult:
        approved = authors.approved_from_env()
        if approved is None:
            return Failed(
                error=WorkflowError(
                    code="RESEARCH_COLLECTOR_NOT_CONFIGURED",
                    message="No approved collector principal is configured",
                )
            )
        observations_table = await service.describe_table(auth, config.table.table_id)
        findings_table = await service.describe_table(auth, config.findings_table.table_id)
        refusals = _schema_refusals("observations", observations_table) + _schema_refusals(
            "findings", findings_table
        )
        if refusals:
            return Failed(
                error=WorkflowError(
                    code="RESEARCH_TABLE_SCHEMA",
                    message="A research table is not the expected table",
                )
            )
        try:
            observations = await _load_all(service, auth, observations_table, approved)
        except _Refused as refused:
            return Failed(
                error=WorkflowError(
                    code=refused.code, message="An observation has an untrusted writer"
                )
            )
        stored = await _load_all(service, auth, findings_table, None)
        if observations is None or stored is None:
            return Failed(
                error=WorkflowError(
                    code="RESEARCH_BATCH_TOO_LARGE",
                    message="More rows than one publication batch holds",
                )
            )
        try:
            if config.mode == "findings":
                rows = publication.publish_findings(
                    observations, stored, organization_id=str(auth.organization_id)
                )
                output = ResearchPublishOutput(
                    rows=rows,
                    review_fingerprint=publication.reviewable_findings_fingerprint(rows),
                )
            else:
                assert review_fingerprint is not None
                rows = publication.publish_briefs(
                    observations,
                    stored,
                    organization_id=str(auth.organization_id),
                    expected_review_fingerprint=review_fingerprint,
                )
                output = ResearchPublishOutput(rows=rows)
        except guard.ResearchGuardError as exc:
            return Failed(error=WorkflowError(code=exc.code, message=exc.message))
        return Completed[ResearchPublishOutput](output=output)

    return await with_service(work)
