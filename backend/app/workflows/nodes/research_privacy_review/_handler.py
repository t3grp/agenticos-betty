"""`research.privacy_review`: release only the verified findings, through the research guard."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services import betty_research as research
from app.services import betty_research_guard as guard
from app.services import betty_research_stage as stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchPrivacyReviewConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchPrivacyReviewInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    upstream_status: Literal["ok"]
    stage_ref: str
    checked_at: str


class ResearchPrivacyReviewOutput(BaseModel):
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
    if not isinstance(node_input, ResearchPrivacyReviewInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_PRIVACY_NOT_CONFIGURED", message="This step needs checked findings"
            )
        )
    now = _clock(node_input.checked_at)
    if now is None:
        return Failed(
            error=WorkflowError(
                code="RESEARCH_PRIVACY_BAD_CLOCK", message="checked_at needs a timezone"
            )
        )
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            checked = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.stage_ref,
                table=research.STAGE_CHECKED,
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return Completed[ResearchPrivacyReviewOutput](
                output=ResearchPrivacyReviewOutput(status="refused", code=exc.code)
            )
        try:
            release = research.release_findings(checked)
        except guard.ResearchGuardError:
            return Completed[ResearchPrivacyReviewOutput](
                output=ResearchPrivacyReviewOutput(status="refused", code="guard_error")
            )
        ref = await stage.stage_rows(
            db, organization_id=org, table=research.STAGE_CITED, rows=release.rows, now=now
        )
    return Completed[ResearchPrivacyReviewOutput](
        output=ResearchPrivacyReviewOutput(
            status="ok",
            stage_ref=ref,
            counts={
                "checked": len(checked),
                "released": len(release.rows),
                "dropped": release.dropped,
            },
        )
    )
