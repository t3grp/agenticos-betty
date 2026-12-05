"""`research.brief`: draft one brief over the cited findings. A brief that loses its citations is refused."""

from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services import betty_research as research
from app.services import betty_research_stage as stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchBriefConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchBriefInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    upstream_status: Literal["ok", "refused"]
    upstream_code: str = ""
    stage_ref: str


class ResearchBriefOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "refused"]
    code: str = ""
    stage_ref: str = ""
    counts: dict[str, int] = {}


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchBriefInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_BRIEF_NOT_CONFIGURED", message="This step needs cited findings"
            )
        )
    if node_input.upstream_status != "ok":
        return Completed[ResearchBriefOutput](
            output=ResearchBriefOutput(
                status="refused", code=node_input.upstream_code or "upstream_refused"
            )
        )
    now = datetime.now(UTC)
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            cited = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.stage_ref,
                table=research.STAGE_CITED,
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return Completed[ResearchBriefOutput](
                output=ResearchBriefOutput(status="refused", code=exc.code)
            )
        outcome = research.publish_brief(cited)
        if outcome.status != "ok":
            return Completed[ResearchBriefOutput](
                output=ResearchBriefOutput(status="refused", code=outcome.code)
            )
        ref = await stage.stage_rows(
            db, organization_id=org, table=research.STAGE_BRIEFS, rows=outcome.rows, now=now
        )
    return Completed[ResearchBriefOutput](
        output=ResearchBriefOutput(
            status="ok",
            stage_ref=ref,
            counts={"briefs": len(outcome.rows), "cited": outcome.cited},
        )
    )
