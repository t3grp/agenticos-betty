"""What an account set up before its address was confirmed, and its owner's say over it.

Until an address is confirmed anybody could have registered it. When the first
confirmation comes from somebody other than the person holding the account's
password, `UserService.prove_address` ends the earlier password, sessions and
credentials - and that leaves what was *built* in the meantime: routines and
schedules that would go on running as the account, triggers, watches, MCP
connections, agents, organizations.

So the same moment pauses or fences everything that runs on its own (`hold`)
and records when (`users.pre_confirmation_cutoff`). The owner then reviews what
was set up before it (`list_for`): each paused thing is turned back on or deleted,
an agent can be deleted, and an organization or an organization's MCP connection
is shown so they know it exists. Nothing is deleted without them.

The review shows only what the person can reach today, and every action goes
through the service that owns the thing, with its own access check - membership
they have since lost, or an agent they no longer see, takes the item off the list.

A confirmation from the person holding the password, from an administrator, or
from the deployment's operator holds nothing: it is the same person, or somebody
vouching for them.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.exceptions import AuthorizationError, BadRequestError, NotFoundError
from app.core.permissions import AuthContext
from app.db.models.user import User
from app.db.session import get_table_maintenance_context
from app.db.table_rls import TableRlsConfigurationError, bind_table_access, table_rls_state
from app.repositories import organization_repo, user_repo
from app.repositories import pre_confirmation as pre_confirmation_repo
from app.repositories import virtual_table_trigger as trigger_repo
from app.schemas.agent_trigger import TriggerUpdate
from app.schemas.mcp_connection import McpConnectionUpdate
from app.schemas.pre_confirmation import (
    PreConfirmationAction,
    PreConfirmationItem,
    PreConfirmationKind,
    PreConfirmationList,
)
from app.schemas.virtual_table_trigger import TableTriggerUpdate
from app.schemas.watch import WatchUpdate
from app.schemas.workflow_exposure import WorkflowExposureUpdate
from app.services.access import member_context
from app.services.agent_registry import AgentRegistryService
from app.services.agent_trigger import AgentTriggerService
from app.services.mcp_connection import McpConnectionService
from app.services.virtual_tables.triggers import TableTriggerService
from app.services.watches import WatchService
from app.services.workflow_exposure import WorkflowExposureService

Act = Callable[[], Awaitable[object]]


@dataclass
class _Entry:
    item: PreConfirmationItem
    acts: dict[PreConfirmationAction, Act]


class PreConfirmationService:
    """Hold, list and settle what an account set up before its address was confirmed."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self._contexts: dict[UUID, AuthContext | None] = {}
        self._organization_names: dict[UUID, str | None] = {}

    async def hold(self, user: User) -> None:
        """Pause or fence what runs on its own as the person and open their review."""
        await pre_confirmation_repo.pause_running(self.db, user_id=user.id)
        await user_repo.update(
            self.db, db_user=user, update_data={"pre_confirmation_cutoff": func.clock_timestamp()}
        )

    async def list_for(self, user_id: UUID) -> PreConfirmationList:
        """What the person set up before the address was confirmed and can still reach."""
        user = await user_repo.get_by_id(self.db, user_id)
        cutoff = user.pre_confirmation_cutoff if user is not None else None
        if cutoff is None:
            return PreConfirmationList(items=[])
        entries = await self._entries(user_id, cutoff)
        return PreConfirmationList(confirmed_at=cutoff, items=[entry.item for entry in entries])

    async def act(
        self,
        user_id: UUID,
        *,
        kind: PreConfirmationKind,
        item_id: UUID,
        action: PreConfirmationAction,
    ) -> None:
        """Turn one listed thing back on, or delete it, through the service that owns it.

        Raises:
            NotFoundError: It is not on the person's review.
            BadRequestError: It is listed, but this action is not one it offers.
        """
        table_trigger_resume = kind == "table_trigger" and action == "resume"
        if table_trigger_resume:
            # A fenced resume locks the cutoff in its write session; do not lock it here.
            user = await user_repo.get_by_id_fresh(self.db, user_id)
        else:
            user = await user_repo.get_by_id_for_update(self.db, user_id, fresh=True)
        cutoff = user.pre_confirmation_cutoff if user is not None else None
        entries = await self._entries(user_id, cutoff) if cutoff is not None else []
        entry = next(
            (e for e in entries if e.item.kind == kind and e.item.id == item_id),
            None,
        )
        if entry is None:
            raise NotFoundError(
                message="Nothing like that was set up before you confirmed this address",
                details={"kind": kind, "id": item_id},
            )
        act = entry.acts.get(action)
        if act is None:
            raise BadRequestError(
                message="That cannot be done to this item here",
                details={"kind": kind, "action": action},
            )
        await act()

    async def dismiss(self, user_id: UUID) -> None:
        """Close the review. What is still paused stays paused."""
        # This blocks admission's FOR SHARE; the audit writes need only KEY SHARE.
        user = await user_repo.get_by_id_for_no_key_update(self.db, user_id)
        if user is not None and user.pre_confirmation_cutoff is not None:
            cutoff = user.pre_confirmation_cutoff
            rls_active_at_start = (await table_rls_state(self.db)).active
            if rls_active_at_start:
                async with get_table_maintenance_context(self.db) as maintenance_db:
                    organization_ids = (
                        await trigger_repo.fenced_organizations_for_preconfirmation(
                            maintenance_db, user_id=user_id, cutoff=cutoff
                        )
                    )
                # Membership may be gone, so discover only currently fenced rows
                # through the checked maintenance session. Pause and audit one org
                # per transaction, releasing each audit-chain lock before the next.
                for organization_id in organization_ids:
                    async with get_table_maintenance_context(self.db) as maintenance_db:
                        await TableTriggerService(
                            maintenance_db
                        ).pause_fenced_after_preconfirmation(
                            organization_id=organization_id,
                            user_id=user_id,
                            cutoff=cutoff,
                        )
            else:
                # RLS may have been turned off while this review was open. In
                # that state admissions no longer honor the cutoff, so settle
                # the same fenced rows on the runtime session before clearing it.
                organization_ids = await trigger_repo.fenced_organizations_for_preconfirmation(
                    self.db, user_id=user_id, cutoff=cutoff
                )
                for organization_id in organization_ids:
                    await TableTriggerService(self.db).pause_fenced_after_preconfirmation(
                        organization_id=organization_id,
                        user_id=user_id,
                        cutoff=cutoff,
                    )
            # An operator cutover during the request invalidates which session
            # was safe for discovery and pause. Roll back rather than clear the
            # review fence on a mixed RLS state.
            rls_active_at_end = (await table_rls_state(self.db)).active
            if rls_active_at_end != rls_active_at_start:
                raise TableRlsConfigurationError(
                    "Tables RLS state changed during pre-confirmation dismissal"
                )
            # A failed pause or audit must leave the review fence in place.
            await user_repo.update(
                self.db, db_user=user, update_data={"pre_confirmation_cutoff": None}
            )

    async def _entries(self, user_id: UUID, before: datetime) -> list[_Entry]:
        entries: list[_Entry] = []
        entries += await self._routines(user_id, before)
        entries += await self._workflow_triggers(user_id, before)
        entries += await self._table_triggers(user_id, before)
        entries += await self._watches(user_id, before)
        entries += await self._mcp_connections(user_id, before)
        entries += await self._agents(user_id, before)
        entries += await self._organizations(user_id, before)
        return entries

    async def _context(self, organization_id: UUID, user_id: UUID) -> AuthContext | None:
        if organization_id not in self._contexts:
            self._contexts[organization_id] = await member_context(
                self.db, organization_id=organization_id, user_id=user_id
            )
        return self._contexts[organization_id]

    async def _resume_table_trigger(
        self,
        tenant_sessions: async_sessionmaker[AsyncSession] | None,
        ctx: AuthContext,
        *,
        table_id: UUID,
        trigger_id: UUID,
        cutoff: datetime | None,
    ) -> None:
        if tenant_sessions is None:
            service = TableTriggerService(self.db)
            if cutoff is None:
                await service.set_active(
                    ctx, table_id, trigger_id, TableTriggerUpdate(is_active=True)
                )
            else:
                await service.resume_after_preconfirmation(ctx, table_id, trigger_id, cutoff)
            return

        async with tenant_sessions.begin() as tenant_db:
            await bind_table_access(tenant_db, ctx)
            service = TableTriggerService(tenant_db)
            if cutoff is None:
                await service.set_active(
                    ctx, table_id, trigger_id, TableTriggerUpdate(is_active=True)
                )
            else:
                await service.resume_after_preconfirmation(ctx, table_id, trigger_id, cutoff)

    async def _organization_name(self, organization_id: UUID) -> str | None:
        if organization_id not in self._organization_names:
            organization = await organization_repo.get_by_id(self.db, organization_id)
            self._organization_names[organization_id] = organization.name if organization else None
        return self._organization_names[organization_id]

    async def _reaches(self, check: Callable[[], Awaitable[object]]) -> bool:
        try:
            await check()
        except NotFoundError, AuthorizationError:
            return False
        return True

    async def _item(
        self,
        *,
        kind: PreConfirmationKind,
        item_id: UUID,
        name: str,
        created_at: datetime,
        organization_id: UUID | None = None,
        parent_id: UUID | None = None,
        is_active: bool | None = None,
        acts: dict[PreConfirmationAction, Act],
    ) -> _Entry:
        return _Entry(
            item=PreConfirmationItem(
                kind=kind,
                id=item_id,
                name=name,
                organization_id=organization_id,
                organization_name=(
                    await self._organization_name(organization_id) if organization_id else None
                ),
                parent_id=parent_id,
                created_at=created_at,
                is_active=is_active,
                actions=sorted(acts),
            ),
            acts=acts,
        )

    async def _routines(self, user_id: UUID, before: datetime) -> list[_Entry]:
        agents = AgentRegistryService(self.db)
        triggers = AgentTriggerService(self.db)
        entries: list[_Entry] = []
        for trigger, agent in await pre_confirmation_repo.routines(
            self.db, user_id=user_id, before=before
        ):
            ctx = await self._context(trigger.organization_id, user_id)
            if ctx is None or not await self._reaches(
                lambda ctx=ctx, agent=agent: agents.get(ctx, agent.id)
            ):
                continue
            acts: dict[PreConfirmationAction, Act] = {
                "delete": lambda ctx=ctx, t=trigger: triggers.delete(ctx, t.agent_id, t.id)
            }
            if not trigger.is_active:
                acts["resume"] = lambda ctx=ctx, t=trigger: triggers.update(
                    ctx, t.agent_id, t.id, TriggerUpdate(is_active=True)
                )
            entries.append(
                await self._item(
                    kind="routine",
                    item_id=trigger.id,
                    name=trigger.name or agent.name,
                    created_at=trigger.created_at,
                    organization_id=trigger.organization_id,
                    parent_id=agent.id,
                    is_active=trigger.is_active,
                    acts=acts,
                )
            )
        return entries

    async def _workflow_triggers(self, user_id: UUID, before: datetime) -> list[_Entry]:
        exposures = WorkflowExposureService(self.db)
        entries: list[_Entry] = []
        for exposure, workflow in await pre_confirmation_repo.workflow_triggers(
            self.db, user_id=user_id, before=before
        ):
            ctx = await self._context(exposure.organization_id, user_id)
            if ctx is None or not await self._reaches(
                lambda ctx=ctx, w=workflow: exposures.get_for_workflow(ctx, w.id)
            ):
                continue
            acts: dict[PreConfirmationAction, Act] = {}
            if not exposure.is_active:
                acts["resume"] = lambda ctx=ctx, e=exposure: exposures.set_active(
                    ctx, e.workflow_id, e.id, WorkflowExposureUpdate(is_active=True)
                )
            entries.append(
                await self._item(
                    kind="workflow_trigger",
                    item_id=exposure.id,
                    name=workflow.name,
                    created_at=exposure.created_at,
                    organization_id=exposure.organization_id,
                    parent_id=workflow.id,
                    is_active=exposure.is_active,
                    acts=acts,
                )
            )
        return entries

    async def _table_triggers(self, user_id: UUID, before: datetime) -> list[_Entry]:
        exposures = WorkflowExposureService(self.db)
        entries: list[_Entry] = []
        organizations = await organization_repo.list_for_user(self.db, user_id)
        rls_active = (await table_rls_state(self.db)).active
        tenant_sessions = (
            async_sessionmaker(self.db.bind, expire_on_commit=False)
            if rls_active and len(organizations) > 1
            else None
        )
        for organization, _role in organizations:
            if tenant_sessions is None:
                ctx = await member_context(
                    self.db, organization_id=organization.id, user_id=user_id
                )
                if ctx is None:
                    continue
                if rls_active:
                    await bind_table_access(self.db, ctx)
                pairs = await pre_confirmation_repo.table_triggers(
                    self.db,
                    organization_id=organization.id,
                    user_id=user_id,
                    before=before,
                )
            else:
                async with tenant_sessions.begin() as tenant_db:
                    ctx = await member_context(
                        tenant_db, organization_id=organization.id, user_id=user_id
                    )
                    if ctx is None:
                        continue
                    await bind_table_access(tenant_db, ctx)
                    pairs = await pre_confirmation_repo.table_triggers(
                        tenant_db,
                        organization_id=organization.id,
                        user_id=user_id,
                        before=before,
                    )
            # Keep the freshly checked membership context for the workflow access
            # check and the tenant-scoped action below.
            self._contexts[organization.id] = ctx
            for trigger, workflow in pairs:
                if not await self._reaches(
                    lambda ctx=ctx, w=workflow: exposures.get_for_workflow(ctx, w.id)
                ):
                    continue
                fenced = self._table_trigger_fenced(trigger, before)
                acts: dict[PreConfirmationAction, Act] = {}
                if fenced:
                    acts["resume"] = (
                        lambda ctx=ctx, t=trigger, cutoff=before: self._resume_table_trigger(
                            tenant_sessions,
                            ctx,
                            table_id=t.table_id,
                            trigger_id=t.id,
                            cutoff=cutoff,
                        )
                    )
                elif not trigger.is_active:
                    acts["resume"] = (
                        lambda ctx=ctx, t=trigger: self._resume_table_trigger(
                            tenant_sessions,
                            ctx,
                            table_id=t.table_id,
                            trigger_id=t.id,
                            cutoff=None,
                        )
                    )
                entries.append(
                    await self._item(
                        kind="table_trigger",
                        item_id=trigger.id,
                        name=workflow.name,
                        created_at=trigger.created_at,
                        organization_id=trigger.organization_id,
                        parent_id=workflow.id,
                        is_active=trigger.is_active and not fenced,
                        acts=acts,
                    )
                )
        return entries

    @staticmethod
    def _table_trigger_fenced(trigger: VirtualTableTrigger, cutoff: datetime) -> bool:
        """Whether the cutoff still fences this pre-existing trigger."""
        return trigger.created_at < cutoff and (
            trigger.activated_at is None or trigger.activated_at <= cutoff
        )

    async def _watches(self, user_id: UUID, before: datetime) -> list[_Entry]:
        watches = WatchService(self.db)
        entries: list[_Entry] = []
        for watch in await pre_confirmation_repo.watches(self.db, user_id=user_id, before=before):
            ctx = await self._context(watch.organization_id, user_id)
            if ctx is None:
                continue
            acts: dict[PreConfirmationAction, Act] = {
                "delete": lambda ctx=ctx, w=watch: watches.delete(ctx, w.id)
            }
            if not watch.is_active:
                acts["resume"] = lambda ctx=ctx, w=watch: watches.update(
                    ctx, w.id, WatchUpdate(is_active=True)
                )
            entries.append(
                await self._item(
                    kind="watch",
                    item_id=watch.id,
                    name=watch.title,
                    created_at=watch.created_at,
                    organization_id=watch.organization_id,
                    is_active=watch.is_active,
                    acts=acts,
                )
            )
        return entries

    async def _mcp_connections(self, user_id: UUID, before: datetime) -> list[_Entry]:
        connections = McpConnectionService(self.db)
        entries: list[_Entry] = []
        for connection in await pre_confirmation_repo.mcp_connections(
            self.db, user_id=user_id, before=before
        ):
            acts: dict[PreConfirmationAction, Act] = {}
            organization_id = connection.organization_id
            if connection.scope == "user":
                organization_id = None
                acts["delete"] = lambda c=connection: connections.delete(
                    user_id=user_id, connection_id=c.id
                )
                if not connection.is_enabled:
                    acts["resume"] = lambda c=connection: connections.update(
                        user_id=user_id,
                        connection_id=c.id,
                        data=McpConnectionUpdate(is_enabled=True),
                    )
            else:
                ctx = await self._context(organization_id, user_id) if organization_id else None
                if ctx is None or not await self._reaches(
                    lambda ctx=ctx, c=connection: connections.get_org_connection(ctx, c.id)
                ):
                    continue
            entries.append(
                await self._item(
                    kind="mcp_connection",
                    item_id=connection.id,
                    name=connection.name,
                    created_at=connection.created_at,
                    organization_id=organization_id,
                    is_active=connection.is_enabled,
                    acts=acts,
                )
            )
        return entries

    async def _agents(self, user_id: UUID, before: datetime) -> list[_Entry]:
        agents = AgentRegistryService(self.db)
        entries: list[_Entry] = []
        for agent in await pre_confirmation_repo.agents(self.db, user_id=user_id, before=before):
            ctx = await self._context(agent.organization_id, user_id)
            if ctx is None or not await self._reaches(
                lambda ctx=ctx, a=agent: agents.get(ctx, a.id)
            ):
                continue
            entries.append(
                await self._item(
                    kind="agent",
                    item_id=agent.id,
                    name=agent.name,
                    created_at=agent.created_at,
                    organization_id=agent.organization_id,
                    acts={"delete": lambda ctx=ctx, a=agent: agents.delete(ctx, a.id)},
                )
            )
        return entries

    async def _organizations(self, user_id: UUID, before: datetime) -> list[_Entry]:
        entries: list[_Entry] = []
        for organization in await pre_confirmation_repo.organizations(
            self.db, user_id=user_id, before=before
        ):
            if await self._context(organization.id, user_id) is None:
                continue
            entries.append(
                await self._item(
                    kind="organization",
                    item_id=organization.id,
                    name=organization.name,
                    created_at=organization.created_at,
                    acts={},
                )
            )
        return entries
