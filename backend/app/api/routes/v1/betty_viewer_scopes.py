"""Organization-admin endpoints for Betty viewer grants."""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends

from app.api.deps import DBSession, PathOrgAuth, require_in_path_org
from app.api.public_api import PUBLIC
from app.core.exceptions import NotFoundError
from app.core.permissions import Perm
from app.schemas.betty_viewer_scope import (
    BettyDetailRead,
    BettyViewerScopeRead,
    BettyViewerScopeUpdate,
)
from app.services.betty_viewer_scopes import (
    get_member_scope,
    read_detail_view,
    require_scope_admin,
    require_scope_viewer,
    set_member_scope,
)

router = APIRouter(dependencies=[PUBLIC])


@router.get(
    "/{org_id}/betty/detail/{feature}",
    response_model=BettyDetailRead,
    dependencies=[Depends(require_in_path_org(Perm.BETTY_VIEW))],
)
async def read_betty_detail(org_id: UUID, feature: str, db: DBSession, ctx: PathOrgAuth) -> Any:
    groups = await read_detail_view(db, ctx, organization_id=org_id, feature=feature)
    return BettyDetailRead(feature=feature.strip().casefold(), groups=groups)


@router.get(
    "/{org_id}/betty/viewer-scope",
    response_model=BettyViewerScopeRead,
    dependencies=[Depends(require_in_path_org(Perm.BETTY_VIEW))],
)
async def read_my_betty_scope(org_id: UUID, db: DBSession, ctx: PathOrgAuth) -> Any:
    require_scope_viewer(ctx)
    grant = await get_member_scope(db, organization_id=org_id, user_id=ctx.subject_id)
    if grant is None:
        raise NotFoundError(message="Betty viewer scope not found")
    return BettyViewerScopeRead.model_validate(grant)


@router.get(
    "/{org_id}/betty/viewer-scopes/{user_id}",
    response_model=BettyViewerScopeRead,
    dependencies=[Depends(require_in_path_org(Perm.ROLES_MANAGE))],
)
async def read_member_betty_scope(
    org_id: UUID, user_id: UUID, db: DBSession, ctx: PathOrgAuth
) -> Any:
    require_scope_admin(ctx)
    grant = await get_member_scope(db, organization_id=org_id, user_id=user_id)
    if grant is None:
        raise NotFoundError(message="Betty viewer scope not found")
    return BettyViewerScopeRead.model_validate(grant)


@router.put(
    "/{org_id}/betty/viewer-scopes/{user_id}",
    response_model=BettyViewerScopeRead,
    dependencies=[Depends(require_in_path_org(Perm.ROLES_MANAGE))],
)
async def update_member_betty_scope(
    org_id: UUID,
    user_id: UUID,
    data: BettyViewerScopeUpdate,
    db: DBSession,
    ctx: PathOrgAuth,
) -> Any:
    grant = await set_member_scope(
        db,
        organization_id=org_id,
        ctx=ctx,
        target_user_id=user_id,
        data=data,
    )
    return BettyViewerScopeRead.model_validate(grant)
