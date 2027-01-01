"""`bee.collect_job_ads`: count the open ads on MyCareersFuture and keep the summary.

Only `app.services.job_ads` decides what is asked and kept. Two totals leave this node. A
collection that cannot be used fails the run and stores nothing, so the figures shown stay.
"""

from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict

from app.db.session import get_worker_db_context
from app.services import job_ads
from app.services.official_statistics import CollectError
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError


class BeeCollectJobAdsOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    open_ads: int
    groups: int


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Collect and store the summary, or report the code and the group that stopped it."""
    if not job_ads.enabled():
        return Failed(
            error=WorkflowError(code="JOB_ADS_OFF", message="Collecting job ads is switched off")
        )
    try:
        ads = await job_ads.collect(datetime.now(UTC))
    except CollectError as exc:
        return Failed(
            error=WorkflowError(
                code=exc.code,
                message="The job ads could not be counted",
                details={"source": exc.source},
            )
        )
    async with get_worker_db_context() as db:
        await job_ads.save(db, context.current().auth, ads)
    return Completed[BeeCollectJobAdsOutput](
        output=BeeCollectJobAdsOutput(
            open_ads=ads.open_ads, groups=len(ads.levels) + len(ads.roles)
        )
    )
