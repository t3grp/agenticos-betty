"""Authenticated BEE payload staging; workflow import, publish and run use existing APIs."""

from typing import Any

from fastapi import APIRouter, Depends, status

from app.api.deps import Auth, DBSession, require
from app.api.public_api import PUBLIC
from app.core.permissions import Perm
from app.schemas.bee_runtime import BeePayloadStageCreate, BeePayloadStageRead
from app.services import bee_runtime

router = APIRouter(dependencies=[PUBLIC])


@router.post(
    "/payloads",
    response_model=BeePayloadStageRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require(Perm.TABLES_EDIT))],
)
async def stage_bee_payload(data: BeePayloadStageCreate, db: DBSession, ctx: Auth) -> Any:
    """Stage a catalog/pages BEE payload for one hour; return refs and clock metadata only.

    Default-off: BETTY_BEE_WORKFLOWS_ENABLED=1 and BETTY_BEE_ORGANIZATION_ID
    must pin this caller's nonpersonal organization. The payload is capped at
    8 MiB after JSON encoding. No external fetch, publication or run occurs.

    Import the packaged BEE graph with POST /workflows/import, resolve its table
    bindings and publish with the existing APIs. Start POST /workflow-runs with
    input containing only payload_ref, checked_at and run_id from this response.
    bee.intake and bee.promote still validate the staged data before table writes.
    """
    return await bee_runtime.stage_payload(db, ctx, data.payload)
