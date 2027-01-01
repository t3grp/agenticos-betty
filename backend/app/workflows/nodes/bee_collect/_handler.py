"""`bee.collect`: fetch the approved official statistics and stage them for `bee.intake`.

Only the sources pinned in `app.services.official_statistics` are requested. The collected payload
is staged for the run's own organization, and only its opaque ref and counts leave this node. A
collection that cannot be used fails the run before anything is written, so the figures already
shown stay as they are.
"""

from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.db.session import get_worker_db_context
from app.services import bee_stage, official_statistics
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class BeeCollectOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    payload_ref: str = Field(description="The staged payload's opaque ref")
    figures: int
    removed: list[str] = Field(
        default_factory=list, description="Sources whose publisher no longer has the dataset"
    )


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Collect, stage and report the ref, or the code and the source that stopped it."""
    now = datetime.now(UTC)
    try:
        collected = await official_statistics.collect(now)
    except official_statistics.CollectError as exc:
        return Failed(
            error=WorkflowError(
                code=exc.code,
                message="The official statistics could not be collected",
                details={"source": exc.source},
            )
        )
    run = context.current()
    async with get_worker_db_context() as db:
        ref = await bee_stage.stage_payload(db, run.auth, collected.payload, now=datetime.now(UTC))
    return Completed[BeeCollectOutput](
        output=BeeCollectOutput(
            payload_ref=str(ref), figures=collected.figures, removed=list(collected.removed)
        )
    )
