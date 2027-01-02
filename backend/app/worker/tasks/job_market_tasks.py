"""Job market collection jobs.

The scheduled sweep only queues runs for sources that are enabled and idle; the
per-run job does the network work and records its outcome on the run row. Both
open their own session because the work outlives the request that asked for it.
"""

from app.db.session import get_db_context
from app.services.job_market import JobMarketService
from app.worker.jobs import JobMarketRun, Tick


async def run_job_market(payload: JobMarketRun) -> int:
    """Fetch one source's listing page, parse it and upsert its postings."""

    async with get_db_context() as db:
        return await JobMarketService(db).execute_run(payload.run_id)


async def collect_job_market(_tick: Tick) -> int:
    """Queue one run per enabled board that has nothing queued or running."""

    async with get_db_context() as db:
        return await JobMarketService(db).collect_all()
