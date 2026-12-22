"""Betty-specific market reads."""

from typing import Any

from fastapi import APIRouter, Response

from app.api.deps import Auth, VirtualTableSvc
from app.api.public_api import PUBLIC
from app.api.routes.v1._betty_market import BettyMarketRead, read_ddss_market

router = APIRouter(dependencies=[PUBLIC])


@router.get("/ddss-sea", response_model=BettyMarketRead)
async def read_ddss_sea_market(
    service: VirtualTableSvc,
    ctx: Auth,
    response: Response,
) -> Any:
    """Return current DDSS totals only, after snapshot and field projection."""
    response.headers["Cache-Control"] = "private, no-store"
    return await read_ddss_market(service, ctx)
