"""Betty-specific market reads."""

from typing import Any

from fastapi import APIRouter, Depends, Response

from app.api.deps import Auth, DBSession, VirtualTableSvc, require
from app.api.routes.v1._betty_market import BettyMarketRead, read_ddss_market
from app.core.permissions import Perm
from app.services.betty_job_sources import Market, WebsiteReport, read_websites
from app.services.job_ads import JobAdsReport, read_job_ads

router = APIRouter()


@router.get("/ddss-sea", response_model=BettyMarketRead)
async def read_ddss_sea_market(
    service: VirtualTableSvc,
    ctx: Auth,
    response: Response,
) -> Any:
    """Return current DDSS totals only, after snapshot and field projection."""
    response.headers["Cache-Control"] = "private, no-store"
    return await read_ddss_market(service, ctx)


@router.get(
    "/job-sources",
    response_model=WebsiteReport,
    dependencies=[Depends(require(Perm.BETTY_VIEW, Perm.TABLES_VIEW))],
)
async def read_market_sources(market: Market, db: DBSession, ctx: Auth, response: Response) -> Any:
    """Return monthly posting counts separately from the historical workforce snapshot."""
    response.headers["Cache-Control"] = "private, no-store"
    return await read_websites(db, ctx, market)


@router.get(
    "/job-ads",
    response_model=JobAdsReport,
    dependencies=[Depends(require(Perm.BETTY_VIEW, Perm.TABLES_VIEW))],
)
async def read_market_job_ads(market: Market, db: DBSession, ctx: Auth, response: Response) -> Any:
    """Return each job site's latest weekly count of open ads by role and level."""
    response.headers["Cache-Control"] = "private, no-store"
    return await read_job_ads(db, ctx, market)
