"""Betty viewer-scope persistence."""

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.betty_viewer_scope import BettyViewerScope
from app.schemas.betty_viewer_scope import BettyViewerScopeUpdate


async def get(
    db: AsyncSession, *, organization_id: UUID, user_id: UUID
) -> BettyViewerScope | None:
    """Return the current member grant, if one has been assigned."""
    result = await db.execute(
        select(BettyViewerScope).where(
            BettyViewerScope.organization_id == organization_id,
            BettyViewerScope.user_id == user_id,
        )
    )
    return result.scalar_one_or_none()


async def upsert(
    db: AsyncSession,
    *,
    organization_id: UUID,
    user_id: UUID,
    data: BettyViewerScopeUpdate,
    actor_user_id: UUID,
) -> BettyViewerScope:
    """Create or replace the member grant without committing the request session."""
    fields = {
        "role_code": data.role_code,
        "country_scopes": data.country_scopes,
        "industry_scopes": data.industry_scopes,
        "role_family_scopes": data.role_family_scopes,
        "feature_scopes": data.feature_scopes,
        "environment_scopes": data.environment_scopes,
        "field_redaction_policy": data.field_redaction_policy,
        "export_policy": data.export_policy,
        "created_by_user_id": actor_user_id,
        "updated_by_user_id": actor_user_id,
    }
    statement = (
        pg_insert(BettyViewerScope)
        .values(organization_id=organization_id, user_id=user_id, **fields)
        .on_conflict_do_update(
            index_elements=[BettyViewerScope.organization_id, BettyViewerScope.user_id],
            set_={
                **{key: value for key, value in fields.items() if key != "created_by_user_id"},
                "updated_at": func.now(),
            },
        )
        .returning(BettyViewerScope)
    )
    result = await db.execute(statement)
    return result.scalar_one()
