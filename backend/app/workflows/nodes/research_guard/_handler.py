"""`research.guard`: release the staged observations through the research guard, and stage the release.

The guard decides; this node does not. A withheld row keeps no figure and is counted under its
reason: `missing_count` when it has no integer `n` (the guard's own label, `small_count`, does not
name that case), `small_count` when the count is under the floor. A blocked row is dropped and counted.
A guard error refuses the batch, so nothing is released.
"""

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


class ResearchGuardConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchGuardInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    upstream_status: Literal["ok"]
    stage_ref: str
    checked_at: str


class ResearchGuardOutput(BaseModel):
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


def _refused(code: str) -> Completed[ResearchGuardOutput]:
    return Completed[ResearchGuardOutput](output=ResearchGuardOutput(status="refused", code=code))


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchGuardInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_GUARD_NOT_CONFIGURED", message="This step needs staged observations"
            )
        )
    now = _clock(node_input.checked_at)
    if now is None:
        return Failed(
            error=WorkflowError(
                code="RESEARCH_GUARD_BAD_CLOCK", message="checked_at needs a timezone"
            )
        )
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            rows = await stage.read_rows(
                db,
                organization_id=org,
                stage_ref=node_input.stage_ref,
                table=research.STAGE_OBSERVATIONS,
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return _refused(exc.code)
        try:
            release = research.release_observations(rows)
        except guard.ResearchGuardError:
            return _refused("guard_error")
        ref = await stage.stage_rows(
            db, organization_id=org, table=research.STAGE_RELEASED, rows=release.rows, now=now
        )
    return Completed[ResearchGuardOutput](
        output=ResearchGuardOutput(
            status="ok",
            stage_ref=ref,
            counts={
                "observations": len(rows),
                "released": len(release.rows),
                "dropped": release.dropped,
                "missing_count": release.withheld.get("missing_count", 0),
                "small_count": release.withheld.get("small_count", 0),
            },
        )
    )
