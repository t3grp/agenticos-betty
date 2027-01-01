"""`bee.collect_job_ads`: count the open ads on one job site and keep the summary.

Only the `job_ads` services decide what is asked and kept. Two totals leave this node. A
collection that cannot be used or stored fails the run without a retry, which would ask the site
for everything again, so the figures shown stay.
"""

import logging
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.db.session import get_worker_db_context
from app.services import job_ads, job_ads_thailand
from app.services.official_statistics import CollectError
from app.services.workflow_execution import context
from app.workflows.contracts.results import Completed, Failed, NodeResult, WorkflowError

logger = logging.getLogger(__name__)


class BeeCollectJobAdsConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    site: job_ads.Site = Field(default="mycareersfuture", description="The job site to count")


class BeeCollectJobAdsOutput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    open_ads: int
    groups: int


def _failed(code: str, message: str, **details: str) -> Failed:
    return Failed(error=WorkflowError(code=code, message=message, details=details))


async def handle(config: BaseModel | None, node_input: BaseModel | None) -> NodeResult:
    """Collect and store the summary, or report the code and the group that stopped it."""
    auth = context.current().auth
    site = (config if isinstance(config, BeeCollectJobAdsConfig) else BeeCollectJobAdsConfig()).site
    if not job_ads.enabled(site):
        return _failed("JOB_ADS_OFF", "Collecting job ads is switched off")
    if not job_ads.may_save(auth):
        return _failed("JOB_ADS_NOT_PERMITTED", "This run may not store figures here")
    try:
        if site == "mycareersfuture":
            ads = await job_ads.collect(datetime.now(UTC))
        else:
            ads = await job_ads_thailand.collect(site, datetime.now(UTC))
    except CollectError as exc:
        return _failed(exc.code, "The job ads could not be counted", source=exc.source)
    try:
        async with get_worker_db_context() as db:
            await job_ads.save(db, auth, site, ads)
    except Exception:  # any error left to the engine could repeat the whole collection
        logger.exception("Storing the job ad counts failed")
        return _failed("JOB_ADS_NOT_SAVED", "The job ad counts could not be stored")
    return Completed[BeeCollectJobAdsOutput](
        output=BeeCollectJobAdsOutput(
            open_ads=ads.open_ads, groups=len(ads.levels) + len(ads.roles)
        )
    )
