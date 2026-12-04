"""`research.intake`: read the staged research payload by its ref and stage its observation rows.

The payload is read under the run's own organization. It must hold an `observations` list of rows;
anything else is refused before any row is staged. The output carries a ref and counts, never rows.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.db.session import get_worker_db_context
from app.services import bee_stage
from app.services import betty_research as research
from app.services import betty_research_stage as stage
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class ResearchIntakeConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ResearchIntakeInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    payload_ref: str
    checked_at: str


class ResearchIntakeOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "refused"]
    code: str = ""
    stage_ref: str = ""
    counts: dict[str, int] = {}


def _refused(code: str) -> Completed[ResearchIntakeOutput]:
    return Completed[ResearchIntakeOutput](output=ResearchIntakeOutput(status="refused", code=code))


def _clock(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    if not isinstance(node_input, ResearchIntakeInput):
        return Failed(
            error=WorkflowError(
                code="RESEARCH_INTAKE_NOT_CONFIGURED", message="This step needs a staged payload"
            )
        )
    now = _clock(node_input.checked_at)
    if now is None:
        return Failed(
            error=WorkflowError(
                code="RESEARCH_INTAKE_BAD_CLOCK", message="checked_at needs a timezone"
            )
        )
    org = context.current().auth.organization_id
    async with get_worker_db_context() as db:
        try:
            raw = await bee_stage.read_payload(
                db,
                organization_id=org,
                stage_ref=stage.parse_ref(node_input.payload_ref),
                now=now,
            )
        except bee_stage.StageRefError as exc:
            return _refused(exc.code)
        observations = raw.get("observations")
        if not isinstance(observations, list) or not all(
            isinstance(row, dict) for row in observations
        ):
            return _refused("RESEARCH_PAYLOAD_MALFORMED")
        ref = await stage.stage_rows(
            db,
            organization_id=org,
            table=research.STAGE_OBSERVATIONS,
            rows=observations,
            now=now,
        )
    return Completed[ResearchIntakeOutput](
        output=ResearchIntakeOutput(
            status="ok", stage_ref=ref, counts={"observations": len(observations)}
        )
    )
