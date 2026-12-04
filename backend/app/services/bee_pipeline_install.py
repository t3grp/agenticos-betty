"""Install the BEE intake and promote workflow into one organization, idempotently.

The workflow is saved as a draft and never published or scheduled here. The installer refuses a
personal workspace, validates the graph with the publish validator, and updates the existing
workflow with the same slug rather than adding a second one.
"""

import uuid
from collections.abc import Mapping
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import AuthContext
from app.db.models.organization import Organization
from app.db.models.resource_grant import Visibility
from app.db.models.workflow import Workflow, WorkflowStatus
from app.workflows import bee_pipeline
from app.workflows.graph.validate import validate_graph


class InstallRefused(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


async def install(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    owner_user_id: uuid.UUID,
    tables: Mapping[str, tuple[uuid.UUID, int]],
) -> Workflow:
    """Create or update the draft workflow in `organization_id`, for the given table pins."""
    org = await db.get(Organization, organization_id)
    if org is None:
        raise InstallRefused("organization_not_found")
    if org.is_personal:
        raise InstallRefused("personal_workspace")
    graph = bee_pipeline.build_graph(tables)
    ctx = AuthContext(user_id=owner_user_id, organization_id=organization_id, role="owner")
    graph = await validate_graph(db, ctx, graph)
    document: dict[str, Any] = graph.model_dump(mode="json")
    existing = (
        await db.execute(
            select(Workflow).where(
                Workflow.organization_id == organization_id,
                Workflow.slug == bee_pipeline.SLUG,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.draft_graph = document
        existing.name = bee_pipeline.NAME
        await db.flush()
        return existing
    workflow = Workflow(
        id=uuid.uuid4(),
        organization_id=organization_id,
        owner_user_id=owner_user_id,
        slug=bee_pipeline.SLUG,
        name=bee_pipeline.NAME,
        status=WorkflowStatus.DRAFT.value,
        visibility=Visibility.PRIVATE.value,
        draft_graph=document,
    )
    db.add(workflow)
    await db.flush()
    return workflow
