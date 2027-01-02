"""Job market postings collected from Glassdoor and LinkedIn (Singapore).

Viewing the collected postings is shared reference data (`job_market:view`);
starting a collection drives the stealth browser sidecar and is limited to the
roles holding `job_market:run` (owner, admin, operator). A deployment runs
nothing until its operator turns on ``JOB_MARKET_ENABLED`` and points
``JOB_MARKET_CLOAKBROWSER_CDP_URL`` at the CloakBrowser sidecar.
"""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import Auth, JobMarketSvc, require
from app.core.permissions import Perm
from app.schemas.job_market import (
    JobMarketPostingList,
    JobMarketRunCreate,
    JobMarketRunList,
    JobMarketRunRead,
    JobMarketSourceRead,
)

router = APIRouter()


@router.get(
    "/sources",
    response_model=list[JobMarketSourceRead],
    dependencies=[Depends(require(Perm.JOB_MARKET_VIEW))],
)
async def job_market_sources(service: JobMarketSvc) -> Any:
    """The boards this build knows, whether collection is on, and any run in flight."""

    states = await service.sources()
    return [
        JobMarketSourceRead(
            key=state.definition.key,
            label=state.definition.label,
            listing_url=state.definition.listing_url,
            enabled=state.enabled,
            configured=state.configured,
            active_run_id=state.active_run_id,
        )
        for state in states
    ]


@router.get(
    "/postings",
    response_model=JobMarketPostingList,
    dependencies=[Depends(require(Perm.JOB_MARKET_VIEW))],
)
async def job_market_postings(
    service: JobMarketSvc,
    source: str | None = Query(None, description="Filter to one board: glassdoor or linkedin."),
    company: str | None = Query(None, description="Case-insensitive company name fragment."),
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    """Saved postings, newest sighting first."""

    items, total = await service.list_postings(
        source=source, company=company, limit=limit, offset=offset
    )
    return {"items": items, "total": total}


@router.get(
    "/runs",
    response_model=JobMarketRunList,
    dependencies=[Depends(require(Perm.JOB_MARKET_VIEW))],
)
async def job_market_runs(
    service: JobMarketSvc,
    source: str | None = Query(None, description="Filter to one board: glassdoor or linkedin."),
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Any:
    """Recent collection runs, newest first."""

    items, total = await service.list_runs(source=source, limit=limit)
    return {"items": items, "total": total}


@router.get(
    "/runs/{run_id}",
    response_model=JobMarketRunRead,
    dependencies=[Depends(require(Perm.JOB_MARKET_VIEW))],
)
async def job_market_run(run_id: UUID, service: JobMarketSvc) -> Any:
    """One collection run and how it ended."""

    return await service.get_run(run_id)


@router.post(
    "/runs",
    response_model=JobMarketRunRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require(Perm.JOB_MARKET_RUN))],
)
async def start_job_market_run(data: JobMarketRunCreate, service: JobMarketSvc, ctx: Auth) -> Any:
    """Queue a collection for one board now.

    Refused with 409 while that board already has a run queued or running, and
    with 503 until the deployment enables the feature and configures the sidecar.
    """

    return await service.request_run(source=data.source, requested_by_user_id=ctx.user_id)
