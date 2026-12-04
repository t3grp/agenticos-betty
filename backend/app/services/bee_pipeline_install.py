"""Install the BEE workflows into one organization, idempotently: the intake and promote chain and the research chain.

Each workflow is saved as a draft and never published or scheduled here. The installer refuses a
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
from app.workflows import bee_pipeline, research_pipeline
from app.workflows.graph.model import WorkflowGraph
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
    """Create or update the BEE intake and promote draft in `organization_id`, for the given table pins."""
    graph = bee_pipeline.build_graph(tables)
    return await _save_draft(
        db,
        organization_id=organization_id,
        owner_user_id=owner_user_id,
        slug=bee_pipeline.SLUG,
        name=bee_pipeline.NAME,
        graph=graph,
    )


async def install_research(
    db: AsyncSession, *, organization_id: uuid.UUID, owner_user_id: uuid.UUID
) -> Workflow:
    """Create or update the research chain draft in `organization_id`. It needs no table pins."""
    return await _save_draft(
        db,
        organization_id=organization_id,
        owner_user_id=owner_user_id,
        slug=research_pipeline.SLUG,
        name=research_pipeline.NAME,
        graph=research_pipeline.build_graph(),
    )


async def _save_draft(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    owner_user_id: uuid.UUID,
    slug: str,
    name: str,
    graph: WorkflowGraph,
) -> Workflow:
    org = await db.get(Organization, organization_id)
    if org is None:
        raise InstallRefused("organization_not_found")
    if org.is_personal:
        raise InstallRefused("personal_workspace")
    ctx = AuthContext(user_id=owner_user_id, organization_id=organization_id, role="owner")
    graph = await validate_graph(db, ctx, graph)
    document: dict[str, Any] = graph.model_dump(mode="json")
    existing = (
        await db.execute(
            select(Workflow).where(
                Workflow.organization_id == organization_id, Workflow.slug == slug
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.draft_graph = document
        existing.name = name
        await db.flush()
        return existing
    workflow = Workflow(
        id=uuid.uuid4(),
        organization_id=organization_id,
        owner_user_id=owner_user_id,
        slug=slug,
        name=name,
        status=WorkflowStatus.DRAFT.value,
        visibility=Visibility.PRIVATE.value,
        draft_graph=document,
    )
    db.add(workflow)
    await db.flush()
    return workflow
