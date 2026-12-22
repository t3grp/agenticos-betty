"""Install the BEE workflows into one organization, idempotently.

The intake and promote chain is published with its twice-daily schedule switched on:
provisioning sets the workflow timezone to `Asia/Singapore` (the platform reads a cron
in the workflow's timezone, UTC when none is set) and publishes through the registry
service, which validates the graph and registers the schedule trigger. Publishing an
unattended trigger runs as the publisher, so the caller must be a member session who
can run the workflow - an API key is refused by the publish path. Reinstalling the
same graph in the same timezone is a no-op: no new version is cut. The research chain
stays a draft, never published or scheduled here. Both refuse a personal workspace
and update the existing workflow with the same slug rather than adding a second one.
"""

import uuid
from collections.abc import Mapping
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError
from app.core.permissions import AuthContext, Perm, role_has
from app.db.models.organization import Organization
from app.db.models.resource_grant import Visibility
from app.db.models.workflow import Workflow, WorkflowStatus, WorkflowVersion
from app.schemas.workflow import WorkflowPublish
from app.services.access import WORKFLOW, resolve_access
from app.services.workflow_registry import WorkflowRegistryService
from app.services.workflow_triggers import WorkflowTriggerSync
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
    auth: AuthContext,
    tables: Mapping[str, tuple[uuid.UUID, int]],
) -> Workflow:
    """Create or update the BEE intake workflow, publish it and switch its schedule on.

    Idempotent: when the live version already holds this graph and the workflow
    already keeps the schedule timezone, nothing is republished.
    """
    graph = bee_pipeline.build_graph(tables)
    workflow = await _save_draft(
        db, auth=auth, slug=bee_pipeline.SLUG, name=bee_pipeline.NAME, graph=graph
    )
    document: dict[str, Any] = workflow.draft_graph
    timezone_changed = workflow.settings.get("timezone") != bee_pipeline.TIMEZONE
    if timezone_changed:
        workflow.settings = {**workflow.settings, "timezone": bee_pipeline.TIMEZONE}
        await db.flush()
        if workflow.current_version_id is not None:
            # Already published: keep the live schedule in the new timezone.
            await WorkflowTriggerSync(db).retime(auth, workflow)
    live = (
        await db.get(WorkflowVersion, workflow.current_version_id)
        if workflow.current_version_id is not None
        else None
    )
    if live is None or live.graph != document:
        await WorkflowRegistryService(db).publish(
            auth,
            workflow.id,
            WorkflowPublish(
                expected_revision=workflow.draft_revision,
                note="BEE intake and promote, scheduled twice daily",
            ),
        )
        await db.refresh(workflow)
    return workflow


async def install_research(
    db: AsyncSession,
    *,
    auth: AuthContext,
    analyst_profile_id: uuid.UUID,
    checker_profile_id: uuid.UUID,
    tables: Mapping[str, tuple[uuid.UUID, int]],
    reviewer_user_id: uuid.UUID,
) -> Workflow:
    """Create or update the research chain draft in the caller's organization.

    The installed graph always carries the publication tail: `tables` pins the
    observations, findings and briefs tables, and `reviewer_user_id` is the member
    who approves publication in the approvals queue and is notified once a brief is
    published. The publish validator refuses a reviewer who is not a member able to
    decide approvals, a notification recipient who is not a member, and any table
    pin the caller cannot use.
    """
    try:
        graph = research_pipeline.build_graph(
            analyst_profile_id=analyst_profile_id,
            checker_profile_id=checker_profile_id,
            tables=tables,
            reviewer_user_id=reviewer_user_id,
        )
    except research_pipeline.SameModelProfileError as exc:
        raise InstallRefused("same_model_profile") from exc
    except research_pipeline.PublicationPinsError as exc:
        raise InstallRefused("publication_pins") from exc
    return await _save_draft(
        db, auth=auth, slug=research_pipeline.SLUG, name=research_pipeline.NAME, graph=graph
    )


async def _save_draft(
    db: AsyncSession,
    *,
    auth: AuthContext,
    slug: str,
    name: str,
    graph: WorkflowGraph,
) -> Workflow:
    """Save the draft as the caller, who must hold the permission to create workflows there."""
    if not role_has(auth.role, Perm.WORKFLOWS_CREATE):
        raise AuthorizationError(message="You cannot create workflows in this organization")
    organization_id = auth.organization_id
    owner_user_id = auth.user_id
    org = await db.get(Organization, organization_id)
    if org is None:
        raise InstallRefused("organization_not_found")
    if org.is_personal:
        raise InstallRefused("personal_workspace")
    graph = await validate_graph(db, auth, graph)
    document: dict[str, Any] = graph.model_dump(mode="json")
    existing = (
        await db.execute(
            select(Workflow).where(
                Workflow.organization_id == organization_id, Workflow.slug == slug
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        # Updating a workflow the caller can already see is an edit of that row: the grant on the
        # row decides, not only the role's create permission.
        if not await resolve_access(
            db, auth, existing, Perm.WORKFLOWS_EDIT, resource_type=WORKFLOW
        ):
            raise AuthorizationError(message="You cannot edit this workflow")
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
