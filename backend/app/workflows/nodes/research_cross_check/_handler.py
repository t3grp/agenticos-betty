"""`research.cross_check`: recompute each finding from its own observation, independently of the analyst."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services import betty_research as research
from app.services import betty_research_stage as stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchCrossCheckConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchCrossCheckInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    upstream_status: Literal["ok"]
    findings_ref: str
    observations_ref: str
    checked_at: str


class ResearchCrossCheckOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "refused"]
    code: str = ""
    stage_ref: str = ""
    counts: dict[str, int] = {}


def _clock(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchCrossCheckInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_CROSS_CHECK_NOT_CONFIGURED",
                message="This step needs findings and observations",
            )
        )
    now = _clock(node_input.checked_at)
    if now is None:
        return Failed(
            error=WorkflowError(
                code="RESEARCH_CROSS_CHECK_BAD_CLOCK", message="checked_at needs a timezone"
            )
        )
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            findings = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.findings_ref,
                table=research.STAGE_FINDINGS,
                now=now,
            )
            observations = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.observations_ref,
                table=research.STAGE_RELEASED,
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return Completed[ResearchCrossCheckOutput](
                output=ResearchCrossCheckOutput(status="refused", code=exc.code)
            )
        checked = research.cross_check(findings, observations)
        ref = await stage.stage_rows(
            db, organization_id=org, table=research.STAGE_CHECKED, rows=checked, now=now
        )
    verified = sum(1 for row in checked if row.get("status") == "verified")
    return Completed[ResearchCrossCheckOutput](
        output=ResearchCrossCheckOutput(
            status="ok",
            stage_ref=ref,
            counts={"verified": verified, "disputed": len(checked) - verified},
        )
    )
