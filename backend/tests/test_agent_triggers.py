Warning: truncated output (original token count: 79736)
Total output lines: 6900

"""Tests for scheduling an agent to run itself.

The value here is almost entirely in the refusals: an agent the caller cannot
run, a cron expression that does not parse, a creator who lost access between scheduling
and firing, and a budget that must stop a fired run rather than be retried into
spending the same money again. The registry's own refusals (a missing agent, one
the caller may not run, another tenant's) are proven against the real
`resolve_access` in `tests/test_agent_registry.py`; here `service.agents.get` is
mocked, so these tests are about triggers, not about re-proving that.
"""

import asyncio
import contextlib
import hashlib
import hmac
import json
import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.core.config import settings
from app.core.exceptions import (
    AuthorizationError,
    BadRequestError,
    NotFoundError,
    ValidationError,
)
from app.core.permissions import AuthContext, OrgRoleName, Perm
from app.db.models.agent_run import PartialReason, RunStatus, RunSurface
from app.schemas.agent_trigger import (
    TriggerAttemptRead,
    TriggerCreate,
    TriggerDiscoveryRead,
    TriggerList,
    TriggerRead,
    TriggerUpdate,
)
from app.schemas.routine_notifications import ROUTINE_RESULT_INSTRUCTIONS
from app.services.agent_trigger import (
    AgentTriggerService,
    EventFireDecision,
    _acts_as_themselves,
    _next_fire_from,
    _update_action,
    _with_event_payload,
    github_event_input,
)
from app.services.portal_catalog import DeliveryMode
from app.services.portals import PortalTarget, RegisteredWebhook, WebhookRegistrationForbidden
from app.worker.jobs import FIRE_TRIGGER, FireTrigger

_SIGNING_SECRET = "a-signing-secret-16-plus"

pytestmark = pytest.mark.anyio

_ORG = uuid.uuid4()
_CALLER = uuid.uuid4()


def _ctx(role: str = OrgRoleName.OWNER) -> AuthContext:
    return AuthContext(user_id=_CALLER, organization_id=_ORG, role=role)


def _named(**attributes: object) -> MagicMock:
    """A stand-in with a real `.name` (MagicMock(name=...) names the mock instead)."""
    mock = MagicMock(**{key: value for key, value in attributes.items() if key != "name"})
    mock.name = attributes["name"]
    return mock


def _agent(*, agent_id: uuid.UUID | None = None, name: str = "Nightly") -> MagicMock:
    return _named(
        id=agent_id or uuid.uuid4(),
        name=name,
        has_avatar=True,
        avatar_color=3,
        system_key=None,
        kind="agent",
    )


def _service(agent: MagicMock | None = None) -> AgentTriggerService:
    service = AgentTriggerService(MagicMock())
    service.db.flush = AsyncMock()
    service.db.scalar = AsyncMock(return_value=None)
    service._record_attempt = AsyncMock(
        return_value=TriggerAttemptRead(
            id=uuid.uuid4(),
            activation_id=uuid.uuid4(),
            status="blocked",
            stage="source_review",
            reason="source_review_required",
            occurred_at=datetime.now(UTC),
        )
    )
    # `record_audit` reads the chain head and takes the per-org lock, both via
    # `execute`; the mock must await and answer the head read with an empty chain.
    service.db.execute = AsyncMock()
    service.db.execute.return_value.scalar_one_or_none.return_value = None
    # `create` refreshes the row before returning it, so it serializes without a
    # MissingGreenlet on a live session; the mock must await.
    service.db.refresh = AsyncMock()
    # A cron with no zone reads its maker's account; none here, so UTC.
    service.db.get = AsyncMock(return_value=None)
    # The fire-recovery path rolls its own half-written state back before it
    # reads anything; the mock must await.
    service.db.rollback = AsyncMock()
    # `spawn_after_commit` queues on `Session.info`, a plain dict SQLAlchemy keeps
    # per unit of work. A MagicMock would swallow the append and leave the queued
    # coroutine un-awaited.
    service.db.info = {}
    service.agents = MagicMock()
    service.agents.get = AsyncMock(return_value=agent or _agent())
    service.agents.may_view_configuration = AsyncMock(return_value=True)
    # A preset create resolves its `connection_id` against the caller's org before
    # storing it; the default lets the row through, and a test proving the refusal
    # overrides it with a `NotFoundError` side effect. A polled preset resolves a
    # portal grant instead; the default says "no grant" and the polled tests hand
    # one back whose id matches what they send.
    service.connections.get_org_connection = AsyncMock(
        return_value=_named(id=uuid.uuid4(), name="conn")
    )
    # And a polled portal's connection is a *grant*, invisible to the MCP lookup
    # above - so it is proved through its own one.
    service.connections.get_org_portal_connection = AsyncMock(
        return_value=_named(id=uuid.uuid4(), name="grant", portal_key="google")
    )
    service._polled_source_current = AsyncMock(return_value=True)
    service.sources = MagicMock()
    service.sources.initial = AsyncMock(return_value=_source_policy())
    service.sources.current = AsyncMock(return_value=(_source_policy(), False))
    service.sources.require_current = AsyncMock(return_value=_source_policy())
    return service


def _source_policy():
    from app.schemas.routine_sources import RoutineSourcePolicy

    return RoutineSourcePolicy(
        id=uuid.UUID(int=42),
        consented_by=_CALLER,
        reviewed_at=datetime.now(UTC),
        version_id=uuid.uuid4(),
        scope_hash="a" * 64,
        spec_hash="b" * 64,
    )


def _trigger(**overrides: object) -> MagicMock:
    defaults: dict[str, object] = {
        "id": uuid.uuid4(),
        "chat_mode": "shared",
        "approved_sources": _source_policy().model_dump(mode="json"),
        "organization_id": _ORG,
        "agent_id": uuid.uuid4(),
        "created_by_user_id": _CALLER,
        "is_active": True,
        "environment_id": None,
        "project_id": None,
        "teams_conversation_id": None,
        "trigger_type": "schedule",
        "schedule_kind": "interval",
        "interval_seconds": 300,
        "cron_expression": None,
        "time_zone": None,
        "event_source": None,
        "event_config": {},
        "event_secret_encrypted": None,
        "secret_key_version": None,
        "prompt": "summarise the day",
        "source_id": None,
        "next_fire_at": datetime(2026, 1, 1, tzinfo=UTC),
        "last_fired_at": None,
        "last_delivery_status": None,
        "last_filtered_event": None,
        "last_run_id": None,
        "conversation_id": None,
        "connection_id": None,
        "portal_key": None,
        "delivery_mode": None,
        "provider_webhook_id": None,
        "provider_target": None,
        "runs_as_creator": False,
        "local_target": None,
        "pinned_version_id": None,
        "overlap": "skip",
        "answer_to": "run_log",
        "delivery_conversation_id": None,
        "ends_at": None,
        "monthly_budget_usd": None,
        "consecutive_failures": 0,
        "setup_required": False,
        "setup_issues": [],
    }
    defaults.update(overrides)
    trigger = MagicMock(**defaults)
    trigger.name = overrides.get("name")
    return trigger


def _interval(
    interval_seconds: int = 300, environment_id: uuid.UUID | None = None
) -> TriggerCreate:
    return TriggerCreate(
        prompt="summarise the day",
        schedule_kind="interval",
        interval_seconds=interval_seconds,
        environment_id=environment_id,
    )


def _github_event(**overrides: object) -> TriggerCreate:
    fields: dict[str, object] = {
        "prompt": "triage the issue",
        "trigger_type": "event",
        "event_source": "github",
        "event_secret": _SIGNING_SECRET,
    }
    fields.update(overrides)
    return TriggerCreate(**fields)


def _event_trigger(**overrides: object) -> MagicMock:
    fields: dict[str, object] = {
        "trigger_type": "event",
        "event_source": "github",
        "event_config": {"actions": ["opened"]},
        "event_secret_encrypted": "sealed-ciphertext",
        "secret_key_version": 1,
        "interval_seconds": None,
        "next_fire_at": None,
    }
    fields.update(overrides)
    return _trigger(**fields)


class TestScheduleMath:
    def test_an_interval_trigger_fires_one_interval_from_now(self):
        now = datetime(2026, 1, 1, tzinfo=UTC)
        trigger = _trigger(interval_seconds=600)
        assert _next_fire_from(trigger, now=now) == now + timedelta(seconds=600)

    def test_a_cron_trigger_fires_at_its_next_matching_instant(self):
        """`0 9 * * *` from 10:00 is tomorrow at 09:00, not one interval later -
        and evaluated in UTC, the tz the row is stored and compared in."""
        now = datetime(2026, 1, 1, 10, 0, tzinfo=UTC)
        trigger = _trigger(schedule_kind="cron", interval_seconds=None, cron_expression="0 9 * * *")
        assert _next_fire_from(trigger, now=now) == datetime(2026, 1, 2, 9, 0, tzinfo=UTC)

    def test_a_cron_in_a_zone_fires_at_that_zones_hour_across_daylight_saving(self):
        """`0 9 * * *` in Warsaw is 08:00 UTC in winter and 07:00 UTC in summer:
        the hour the person meant, not a fixed offset that drifts at the switch."""
        trigger = _trigger(
            schedule_kind="cron",
            interval_seconds=None,
            cron_expression="0 9 * * *",
            time_zone="Europe/Warsaw",
        )
        winter = datetime(2026, 1, 1, 10, 0, tzinfo=UTC)
        assert _next_fire_from(trigger, now=winter) == datetime(2026, 1, 2, 8, 0, tzinfo=UTC)
        # 29 March 2026 is the spring switch; the day after fires an hour earlier in UTC.
        spring = datetime(2026, 3, 28, 10, 0, tzinfo=UTC)
        assert _next_fire_from(trigger, now=spring) == datetime(2026, 3, 29, 7, 0, tzinfo=UTC)

    @pytest.mark.parametrize(
        ("changes", "action"),
        [
            ({"is_active": True}, "agent.trigger_resumed"),
            ({"is_active": False}, "agent.trigger_paused"),
            ({"prompt": "x"}, "agent.trigger_updated"),
        ],
    )
    def test_pause_and_resume_are_named_apart_from_an_ordinary_edit(self, changes, action):
        assert _update_action(changes) == action


class TestCreate:
    @pytest.mark.parametrize("kind", ["missing", "foreign_agent"])
    async def test_pin_must_name_one_of_this_agents_versions(self, kind: str) -> None:
        agent = _agent()
        version_id = uuid.uuid4()
        with patch("app.services.agent_trigger.agent_repo.get_version", new=AsyncMock()) as lookup:
            lookup.return_value = (
                None
                if kind != "foreign_agent"
                else _named(id=version_id, agent_id=uuid.uuid4(), name="Other")
            )
            with pytest.raises(NotFoundError, match="Version not found"):
                await _service(agent).create(
                    _ctx(),
                    agent.id,
                    _interval().model_copy(update={"pinned_version_id": version_id}),
                )
            assert lookup.await_args.kwargs["organization_id"] == _ORG

    async def test_pin_and_environment_cannot_both_control_a_fire(self) -> None:
        with pytest.raises(BadRequestError, match="not both"):
            await _service().create(
                _ctx(),
                uuid.uuid4(),
                _interval(environment_id=uuid.uuid4()).model_copy(
                    update={"environment_id": uuid.uuid4(), "pinned_version_id": uuid.uuid4()}
                ),
            )

    async def test_creation_persists_a_valid_pin(self) -> None:
        agent = _agent()
        version_id = uuid.uuid4()
        with (
            patch(
                "app.services.agent_trigger.agent_repo.get_version",
                new=AsyncMock(
                    return_value=_named(id=version_id, agent_id=agent.id, name="Version")
                ),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
            await _service(agent).create(
                _ctx(), agent.id, _interval().model_copy(update={"pinned_version_id": version_id})
            )
        assert repo.create.await_args.kwargs["pinned_version_id"] == version_id

    @pytest.mark.security
    async def test_scheduling_demands_permission_to_run_the_agent(self):
        """Creating a schedule is asserting 'run this agent, repeatedly, as me'."""
        service = _service()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            # A conversation_id already set short-circuits the eager run-log open,
            # which its own test covers; this one is about the permission floor.
            repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
            await service.create(_ctx(), uuid.uuid4(), _interval())
        assert service.agents.get.call_args.kwargs["perm"].value == "agents:run"

    async def test_a_cron_schedule_is_persisted_with_its_next_fire_computed(self):
        agent = _agent()
        service = _service(agent)
        cron = TriggerCreate(prompt="run", schedule_kind="cron", cron_expression="0 9 * * *")
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(
                return_value=_trigger(
                    schedule_kind="cron",
                    interval_seconds=None,
                    cron_expression="0 9 * * *",
                    conversation_id=uuid.uuid4(),
                )
            )
            await service.create(_ctx(), agent.id, cron)
        assert repo.create.call_args.kwargs["cron_expression"] == "0 9 * * *"
        assert repo.create.call_args.kwargs["interval_seconds"] is None
        # The next 09:00 UTC, not an interval out - so the fire lands on the hour.
        assert repo.create.call_args.kwargs["next_fire_at"].hour == 9
        assert repo.create.call_args.kwargs["time_zone"] is None

    async def test_a_cron_schedule_with_no_zone_takes_its_makers_zone(self):
        """A cron with no zone of its own is read where the person making it lives -
        "every day at 9" from Warsaw is nine in Warsaw, not nine in Greenwich."""
        agent = _agent()
        service = _service(agent)
        cron = TriggerCreate(prompt="run", schedule_kind="cron", cron_expression="0 9 * * *")
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.user_repo") as users,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            users.get_by_id = AsyncMock(return_value=MagicMock(time_zone="Europe/Warsaw"))
            repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
            await service.create(_ctx(), agent.id, cron)
        assert repo.create.call_args.kwargs["time_zone"] == "Europe/Warsaw"
        fire = repo.create.call_args.kwargs["next_fire_at"]
        assert fire.astimezone(ZoneInfo("Europe/Warsaw")).hour == 9

    async def test_a_named_zone_wins_over_the_makers_own(self):
        agent = _agent()
        service = _service(agent)
        cron = TriggerCreate(
            prompt="run",
            schedule_kind="cron",
            cron_expression="0 9 * * *",
            time_zone="America/New_York",
        )
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.user_repo") as users,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            users.get_by_id = AsyncMock(return_value=MagicMock(time_zone="Europe/Warsaw"))
            repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
            await service.create(_ctx(), agent.id, cron)
        assert repo.create.call_args.kwargs["time_zone"] == "America/New_York"
        users.get_by_id.assert_not_awaited()

    async def test_a_cron_made_without_a_member_stays_in_utc(self):
        """An API key or a platform caller has no account, so no zone to borrow."""
        agent = _agent()
        service = _service(agent)
        ctx = AuthContext(user_id=None, organization_id=_ORG, role=OrgRoleName.OWNER)
        assert await service._own_time_zone(ctx) is None
        with patch("app.services.agent_trigger.user_repo") as users:
            users.get_by_id = AsyncMock(return_value=None)
            assert await service._own_time_zone(_ctx()) is None

    def test_an_unknown_zone_is_a_422_at_the_schema(self):
        with pytest.raises(PydanticValidationError):
            TriggerCreate(
                prompt="run",
                schedule_kind="cron",
                cron_expression="0 9 * * *",
                time_zone="Mars/Olympus",
            )

    def test_an_unparsable_cron_is_a_422_at_the_schema(self):
        """The database CHECK cannot judge a crontab expression, so the schema
        parses it - a garbled one is a 422 naming the field, never a stored
        schedule that fires nothing."""
        with pytest.raises(PydanticValidationError, match="valid crontab"):
            TriggerCreate(prompt="run", schedule_kind="cron", cron_expression="not a cron")

    def test_a_syntactically_valid_cron_that_never_fires_is_a_422(self):
        """`0 0 31 2 *` - the 31st of February - passes croniter's syntax check
        and then makes `cron_next` exhaust its search and raise. The schema
        resolves one occurrence, so it is a 422 here rather than a 500 at create."""
        with pytest.raises(PydanticValidationError, match="ever fires"):
            TriggerCreate(prompt="run", schedule_kind="cron", cron_expression="0 0 31 2 *")

    def test_a_six_field_cron_with_seconds_is_a_422(self):
        """croniter would accept `* * * * * *` and promise a fire every second,
        but the only heartbeat ticks once a minute - a cadence the platform cannot
        honour is refused rather than accepted and permanently overdue."""
        with pytest.raises(PydanticValidationError, match="valid crontab"):
            TriggerCreate(prompt="run", schedule_kind="cron", cron_expression="* * * * * *")

    def test_an_interval_beyond_the_column_ceiling_is_a_422(self):
        """Without an upper bound the value overflows the `integer` column, and
        `_next_fire` overflows `timedelta` on the way there - both 500s. The ceiling
        refuses it as a 422 before a row is touched."""
        with pytest.raises(PydanticValidationError):
            TriggerCreate(prompt="run", interval_seconds=2_147_483_648)

    def test_a_preset_create_carries_no_event_fields(self):
        """The preset path names a portal and preset instead of a source and
        secret; the service fills the event_* fields from the catalog."""
        create = TriggerCreate(
            prompt="triage",
            trigger_type="event",
            portal_key="github",
            preset_key="issue_opened",
            connection_id=uuid.uuid4(),
            target="acme/api",
        )
        assert create.portal_key == "github"
        assert create.event_source is None

    def test_a_portal_without_a_preset_is_refused(self):
        with pytest.raises(PydanticValidationError, match="given together"):
            TriggerCreate(prompt="x", trigger_type="event", portal_key="github")

    def test_a_preset_alongside_a_hand_set_source_is_refused(self):
        with pytest.raises(PydanticValidationError, match="come from the preset"):
            TriggerCreate(
                prompt="x",
                trigger_type="event",
                portal_key="github",
                preset_key="issue_opened",
                event_source="github",
            )

    def test_a_preset_alongside_an_event_config_override_validates(self):
        """The filter override is the caller's, so a preset carrying one is allowed
        at the schema - the source it is checked against is resolved server-side."""
        create = TriggerCreate(
            prompt="triage",
            trigger_type="event",
            portal_key="google",
            preset_key="any_message",
            event_config={"subject_contains": "invoice"},
        )
        assert create.event_config == {"subject_contains": "invoice"}
        assert create.event_source is None

    def test_a_preset_on_a_schedule_is_refused(self):
        with pytest.raises(PydanticValidationError, match="not valid for a schedule"):
            TriggerCreate(prompt="x", portal_key="github", preset_key="issue_opened")

    async def test_a_new_schedule_is_persisted_and_audited(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()) as audit,
        ):
            repo.create = AsyncMock(
                return_value=_trigger(agent_id=agent.id, conversation_id=uuid.uuid4())
            )
            await service.create(_ctx(), agent.id, _interval(interval_seconds=900))

        assert repo.create.call_args.kwargs["created_by_user_id"] == _CALLER
        assert repo.create.call_args.kwargs["interval_seconds"] == 900
        # First fire is one interval out, not immediate.
        assert repo.create.call_args.kwargs["next_fire_at"] > datetime.now(UTC)
        assert audit.call_args.kwargs["action"] == "agent.trigger_created"

    async def test_creating_a_schedule_opens_its_run_log_conversation_eagerly(self):
        """The sidebar item must be clickable before the first fire, so the
        run-log conversation is opened at create, not lazily on the first fire."""
        agent = _agent(name="Nightly")
        service = _service(agent)
        conversation = MagicMock(id=uuid.uuid4())
        trigger = _trigger(agent_id=agent.id, conversation_id=None)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.conversation_repo") as conversations,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=trigger)
            conversations.create_conversation = AsyncMock(return_value=conversation)
            await service.create(_ctx(), agent.id, _interval())
        conversations.create_conversation.assert_awaited_once()
        assert conversations.create_conversation.call_args.kwargs["title"] == "Nightly - scheduled"
        assert trigger.conversation_id == conversation.id

    async def test_a_fresh_schedule_opens_no_run_log_conversation_at_create(self):
        """`fresh` opens one conversation per fire, so there is no run log to
        open eagerly - and no sidebar item until the first fire runs."""
        agent = _agent(name="Nightly")
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id, conversation_id=None)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.conversation_repo") as conversations,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=trigger)
            conversations.create_conversation = AsyncMock()
            await service.create(
                _ctx(),
                agent.id,
                _interval().model_copy(update={"conversation_mode": "fresh"}),
            )
        conversations.create_conversation.assert_not_called()
        assert repo.create.call_args.kwargs["conversation_mode"] == "fresh"

    async def test_continue_is_the_default_conversation_mode(self):
        """Today's behaviour, spelled out: an omitted mode appends every fire
        to the one run-log conversation, opened at create."""
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.conversation_repo") as conversations,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=_trigger(conversation_id=None))
            conversations.create_conversation = AsyncMock(return_value=MagicMock(id=uuid.uuid4()))
            await service.create(_ctx(), agent.id, _interval())
        assert repo.create.call_args.kwargs["conversation_mode"] == "continue"
        conversations.create_conversation.assert_awaited_once()

    async def test_a_schedule_can_name_the_environment_it_fires(self):
        agent = _agent()
        service = _service(agent)
        environment = MagicMock(agent_id=agent.id)
        environment.id = uuid.uuid4()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_environment_repo") as environments,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
            environments.get = AsyncMock(return_value=environment)
            await service.create(_ctx(), agent.id, _interval(environment_id=environment.id))
        assert repo.create.call_args.kwargs["environment_id"] == environment.id

    async def test_another_agents_environment_cannot_be_scheduled(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_environment_repo") as environments,
        ):
            environments.get = AsyncMock(return_value=MagicMock(agent_id=uuid.uuid4()))
            repo.create = AsyncMock()
            with pytest.raises(NotFoundError, match="Environment"):
                await service.create(_ctx(), agent.id, _interval(environment_id=uuid.uuid4()))
            repo.create.assert_not_called()

    async def test_a_missing_environment_is_refused(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_environment_repo") as environments,
        ):
            environments.get = AsyncMock(return_value=None)
            with pytest.raises(NotFoundError, match="Environment"):
                await service.create(_ctx(), agent.id, _interval(environment_id=uuid.uuid4()))


def _read() -> TriggerRead:
    return TriggerRead(
        id=uuid.uuid4(),
        agent_id=uuid.uuid4(),
        is_active=True,
        trigger_type="schedule",
        schedule_kind="interval",
        interval_seconds=300,
        prompt="run",
        next_fire_at=datetime(2026, 1, 1, tzinfo=UTC),
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )


class TestReading:
    async def test_a_listing_is_scoped_to_the_callers_organization(self):
        agent = _agent()
        service = _service(agent)
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.list_for_agent = AsyncMock(return_value=[])
            await service.list_for_agent(_ctx(), agent.id)
        assert repo.list_for_agent.call_args.kwargs["organization_id"] == _ORG

    @pytest.mark.security
    async def test_seeing_the_schedules_needs_only_permission_to_see_the_agent(self):
        service = _service()
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.list_for_agent = AsyncMock(return_value=[])
            await service.list_for_agent(_ctx(OrgRoleName.VIEWER), uuid.uuid4())
        assert service.agents.get.call_args.kwargs == {"perm": Perm.AGENTS_VIEW}

    async def test_a_listing_flags_only_the_callers_own_rows_without_agents_edit(self):
        """No `agents:edit` on the agent, so `can_manage` is exactly the rows this
        caller created - the controls the agent page renders for a Viewer holding
        an explicit run grant, no longer hidden by a role-only gate."""
        agent = _agent()
        service = _service(agent)
        mine = _read()
        mine.created_by_user_id = _CALLER
        theirs = _read()
        theirs.created_by_user_id = uuid.uuid4()

        async def resolve(_db, _ctx, _agent, perm, **_kw):
            # This caller has configuration visibility and run access, but not edit.
            return perm in {Perm.AGENTS_RUN, Perm.AGENTS_CONFIGURATION}

        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(side_effect=resolve)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[mine, theirs])
            reads = await service.list_for_agent(_ctx(), agent.id)
        by_id = {read.id: read for read in reads}
        assert by_id[mine.id].can_manage is True
        assert by_id[theirs.id].can_manage is False

    @pytest.mark.security
    async def test_a_use_only_agent_share_gets_only_the_discovery_allowlist(self):
        agent = _agent()
        service = _service(agent)
        trigger = _read().model_copy(
            update={
                "prompt": "synthetic private prompt",
                "event_source": "github",
                "event_config": {"repository": "synthetic/private"},
                "source_id": uuid.uuid4(),
                "delivery_mode": "manual",
                "connection_id": uuid.uuid4(),
                "provider_target": "synthetic/private",
                "last_run_id": uuid.uuid4(),
                "conversation_id": uuid.uuid4(),
                "environment_id": uuid.uuid4(),
                "pinned_version_id": uuid.uuid4(),
            }
        )
        ctx = _ctx(OrgRoleName.VIEWER)
        service.agents.may_view_configuration = AsyncMock(return_value=False)
        resolved: list[Perm] = []

        async def resolve(_db, _ctx, _agent, perm, **_kw):
            resolved.append(perm)
            return perm is Perm.AGENTS_RUN

        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_run_repo") as runs,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(side_effect=resolve)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[trigger])
            reads = await service.list_for_agent(ctx, agent.id)

        assert resolved == []
        service.agents.may_view_configuration.assert_awaited_once_with(ctx, agent)
        assert runs.spend_by_trigger_since.await_count == 0
        assert len(reads) == 1
        assert isinstance(reads[0], TriggerDiscoveryRead)
        assert reads[0].id == trigger.id
        assert reads[0].agent_id == trigger.agent_id
        assert reads[0].name == trigger.name
        assert reads[0].can_manage is False
        serialized = reads[0].model_dump()
        assert set(serialized) == {
            "id",
            "agent_id",
            "agent_name",
            "agent_slug",
            "agent_has_avatar",
            "agent_avatar_color",
            "name",
            "is_active",
            "can_manage",
        }
        for field in (
            "prompt",
            "event_source",
            "event_config",
            "source_id",
            "delivery_mode",
            "connection_id",
            "provider_target",
            "webhook_url",
            "last_run_id",
            "conversation_id",
            "environment_id",
            "pinned_version_id",
        ):
            assert field not in serialized

    @pytest.mark.security
    async def test_configuration_access_keeps_full_agent_trigger_reads(self):
        agent = _agent()
        service = _service(agent)
        trigger = _read().model_copy(update={"prompt": "synthetic authorized prompt"})
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[trigger])
            reads = await service.list_for_agent(_ctx(), agent.id)

        assert len(reads) == 1
        assert isinstance(reads[0], TriggerRead)
        assert reads[0].prompt == "synthetic authorized prompt"

    async def test_a_creator_who_lost_run_access_is_shown_no_controls(self):
        """Ownership alone must not advertise controls the write path will refuse:
        `_owned` demands `agents:run` first, so a creator whose run grant was
        revoked would get a 404 from every one of them. The flag says so."""
        agent = _agent()
        service = _service(agent)
        mine = _read()
        mine.created_by_user_id = _CALLER
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=False)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[mine])
            reads = await service.list_for_agent(_ctx(), agent.id)
        assert reads[0].can_manage is False

    async def test_agents_edit_makes_every_row_on_the_agent_manageable(self):
        agent = _agent()
        service = _service(agent)
        theirs = _read()
        theirs.created_by_user_id = uuid.uuid4()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[theirs])
            reads = await service.list_for_agent(_ctx(), agent.id)
        assert reads[0].can_manage is True


class TestOrgListing:
    async def test_the_org_listing_is_filtered_to_agents_the_caller_can_reach(self):
        service = _service()
        reachable = uuid.uuid4()
        # Two rows on one agent, so `can_manage` resolves the agent once and reads
        # the second off the cache rather than querying again.
        shared_agent = _agent(name="Nightly")
        resolve = AsyncMock(return_value=True)
        with (
            patch(
                "app.services.agent_trigger.visible_resource_ids",
                new=AsyncMock(return_value=[reachable]),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=resolve),
        ):
            repo.list_for_organization = AsyncMock(
                return_value=([(_read(), shared_agent), (_read(), shared_agent)], 2)
            )
            items, total = await service.list_for_organization(_ctx())
        # The grant ids are the *shared* set, combined by the repo with the
        # owned-or-org-visible predicate - not the whole filter.
        assert repo.list_for_organization.call_args.kwargs["shared_ids"] == [reachable]
        assert repo.list_for_organization.call_args.kwargs["see_all"] is False
        assert repo.list_for_organization.call_args.kwargs["user_id"] == _CALLER
        assert total == 2
        # The row is named with its agent, which a bare trigger does not carry -
        # and carries the agent's face, so the routines page draws the same
        # avatar every other surface does.
        assert items[0].agent_name == "Nightly"
        assert items[0].agent_has_avatar is True
        assert items[0].agent_avatar_color == 3
        assert items[0].can_manage is True
        # Configuration uses the registry's canonical policy once per agent;
        # run and edit resolve once each for the shared agent, not per row.
        assert resolve.await_count == 2
        service.agents.may_view_configuration.assert_awaited_once_with(_ctx(), shared_agent)

    @pytest.mark.security
    async def test_a_use_only_org_share_gets_only_discovery_fields_on_the_list_route(self):
        service = _service()
        shared_agent = _agent(name="Synthetic agent")
        trigger = _read().model_copy(
            update={
                "prompt": "synthetic private prompt",
                "event_source": "github",
                "event_config": {"repository": "synthetic/private"},
                "source_id": uuid.uuid4(),
                "delivery_mode": "manual",
                "connection_id": uuid.uuid4(),
                "provider_target": "synthetic/private",
                "last_run_id": uuid.uuid4(),
                "conversation_id": uuid.uuid4(),
            }
        )
        ctx = _ctx(OrgRoleName.VIEWER)
        service.agents.may_view_configuration = AsyncMock(return_value=False)
        resolved: list[Perm] = []

        async def resolve(_db, _ctx, _agent, perm, **_kw):
            resolved.append(perm)
            return perm is Perm.AGENTS_RUN

        with (
            patch(
                "app.services.agent_trigger.visible_resource_ids",
                new=AsyncMock(return_value=[shared_agent.id]),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_run_repo") as runs,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(side_effect=resolve)),
        ):
            repo.list_for_organization = AsyncMock(return_value=([(trigger, shared_agent)], 1))
            items, total = await service.list_for_organization(ctx)

        assert total == 1
        assert resolved == []
        service.agents.may_view_configuration.assert_awaited_once_with(ctx, shared_agent)
        assert runs.spend_by_trigger_since.await_count == 0
        assert isinstance(items[0], TriggerDiscoveryRead)
        assert items[0].agent_name == "Synthetic agent"
        response = TriggerList(items=items, total=total)
        serialized = response.model_dump()["items"][0]
        assert set(serialized) == {
            "id",
            "agent_id",
            "agent_name",
            "agent_slug",
            "agent_has_avatar",
            "agent_avatar_color",
            "name",
            "is_active",
            "can_manage",
        }
        for field in (
            "prompt",
            "event_source",
            "event_config",
            "source_id",
            "delivery_mode",
            "connection_id",
            "provider_target",
            "webhook_url",
            "last_run_id",
            "conversation_id",
        ):
            assert field not in serialized

    @pytest.mark.security
    async def test_configuration_access_keeps_full_org_trigger_reads(self):
        service = _service()
        shared_agent = _agent(name="Synthetic agent")
        trigger = _read().model_copy(update={"prompt": "synthetic authorized prompt"})
        with (
            patch(
                "app.services.agent_trigger.visible_resource_ids",
                new=AsyncMock(return_value=[shared_agent.id]),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
        ):
            repo.list_for_organization = AsyncMock(return_value=([(trigger, shared_agent)], 1))
            items, total = await service.list_for_organization(_ctx())

        assert total == 1
        assert isinstance(items[0], TriggerRead)
        assert items[0].prompt == "synthetic authorized prompt"

    async def test_a_role_that_reaches_every_agent_asks_for_no_predicate(self):
        """`visible_resource_ids` returning None means "sees all" - `see_all` True."""
        service = _service()
        with (
            patch(
                "app.services.agent_trigger.visible_resource_ids",
                new=AsyncMock(return_value=None),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        ):
            repo.list_for_organization = AsyncMock(return_value=([], 0))
            await service.list_for_organization(_ctx())
        assert repo.list_for_organization.call_args.kwargs["see_all"] is True
        assert repo.list_for_organization.call_args.kwargs["shared_ids"] == []

    async def test_a_caller_with_no_grants_still_reads_owned_and_org_visible(self):
        """An empty grant set is not "nothing" - the repo predicate still shows the
        caller's own and the org-visible agents, so the listing is not
        short-circuited to empty (that under-included, disagreeing with the agent
        page)."""
        service = _service()
        with (
            patch(
                "app.services.agent_trigger.visible_resource_ids",
                new=AsyncMock(return_value=[]),
            ),
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        ):
            repo.list_for_organization = AsyncMock(return_value=([], 0))
            await service.list_for_organization(_ctx())
        # The repo is called - not skipped - with an empty shared set and see_all
        # false, so it applies the owned-or-org-visible predicate.
        repo.list_for_organization.assert_awaited_once()
        assert repo.list_for_organization.call_args.kwargs["see_all"] is False
        assert repo.list_for_organization.call_args.kwargs["shared_ids"] == []


class TestChangingASchedule:
    async def test_a_trigger_belonging_to_another_agent_is_not_reachable(self):
        """A cross-resource escalation that stays inside one organization."""
        agent = _agent()
        service = _service(agent)
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.get = AsyncMock(return_value=_trigger(agent_id=uuid.uuid4()))
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            with pytest.raises(NotFoundError):
                await service.delete(_ctx(), agent.id, uuid.uuid4())
            repo.delete.assert_not_called()

    async def test_a_trigger_from_another_organization_is_not_reachable(self):
        agent = _agent()
        service = _service(agent)
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.get = AsyncMock(return_value=None)
            with pytest.raises(NotFoundError):
                await service.delete(_ctx(), agent.id, uuid.uuid4())
        assert repo.get.call_args.kwargs["organization_id"] == _ORG

    @pytest.mark.security
    async def test_changing_a_schedule_demands_permission_to_run_the_agent(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=_trigger(agent_id=agent.id))
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            await service.delete(_ctx(), agent.id, repo.get.return_value.id)
        assert service.agents.get.call_args.kwargs["perm"].value == "agents:run"

    async def test_removing_a_schedule_is_recorded(self):
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        audit = AsyncMock()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=audit),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            await service.delete(_ctx(), agent.id, trigger.id)
        repo.delete.assert_awaited_once_with(service.db, trigger)
        assert audit.call_args.kwargs["action"] == "agent.trigger_deleted"

    @pytest.mark.parametrize(
        ("is_active", "action"),
        [(False, "agent.trigger_paused"), (True, "agent.trigger_resumed")],
    )
    async def test_pausing_and_resuming_are_recorded_as_different_acts(self, is_active, action):
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        audit = AsyncMock()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=audit),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock(return_value=trigger)
            await service.update(_ctx(), agent.id, trigger.id, TriggerUpdate(is_active=is_active))
        changes = repo.update.call_args.kwargs["update_data"]
        assert changes["is_active"] is is_active
        assert changes["auto_stopped_at"] is None
        assert ("health_reset_at" in changes) is is_active
        if is_active:
            assert changes["consecutive_failures"] == 0
        # Resuming a schedule advances its next fire from now; pausing leaves it.
        assert ("next_fire_at" in changes) is is_active
        assert audit.call_args.kwargs["action"] == action

    async def test_retiming_to_a_cron_that_never_fires_is_refused_not_a_500(self):
        """A retime reaches `_resolve_cadence`, not the create schema, so the same
        never-fires expression is caught there too - a 422, before `_next_fire`
        would exhaust its search and 500."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock()
            with pytest.raises(BadRequestError, match="ever fires"):
                await service.update(
                    _ctx(), agent.id, trigger.id, TriggerUpdate(cron_expression="0 0 31 2 *")
                )
            repo.update.assert_not_called()

    async def test_retiming_validates_a_named_environment(self):
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_environment_repo") as environments,
        ):
            repo.get = AsyncMock(return_value=trigger)
            environments.get = AsyncMock(return_value=MagicMock(agent_id=uuid.uuid4()))
            with pytest.raises(NotFoundError, match="Environment"):
                await service.update(
                    _ctx(), agent.id, trigger.id, TriggerUpdate(environment_id=uuid.uuid4())
                )

    async def test_an_omitted_field_is_left_untouched(self):
        """`exclude_unset` - retiming must not clear the environment nobody sent."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_environment_repo") as environments,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock(return_value=trigger)
            await service.update(_ctx(), agent.id, trigger.id, TriggerUpdate(interval_seconds=600))
        changes = repo.update.call_args.kwargs["update_data"]
        # The sent field, plus the recomputed next fire; nothing else.
        assert changes["interval_seconds"] == 600
        assert "next_fire_at" in changes
        assert "environment_id" not in changes
        environments.get.assert_not_called()

    async def test_retiming_an_interval_advances_the_next_fire_to_the_new_cadence(self):
        """Shrinking the interval must not wait out the old one - the next fire is
        recomputed from the *new* value, from now."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id, interval_seconds=86400)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock(return_value=trigger)
            await service.update(_ctx(), agent.id, trigger.id, TriggerUpdate(interval_seconds=300))
        next_fire = repo.update.call_args.kwargs["update_data"]["next_fire_at"]
        # Five minutes out, not a day - computed from the new 300s.
        assert next_fire < datetime.now(UTC) + timedelta(seconds=360)

    async def test_an_explicit_null_interval_is_a_clean_refusal_not_a_500(self):
        """`interval_seconds` is a nullable column, so it is not in the schema's
        NOT-NULL null guard; an explicit null on an interval edit is caught by
        `_resolve_cadence`, which names the field with a 400 rather than letting the
        shape CHECK reject it as a 500. No row is touched."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock()
            with pytest.raises(BadRequestError, match="needs interval_seconds"):
                await service.update(
                    _ctx(), agent.id, trigger.id, TriggerUpdate(interval_seconds=None)
                )
            repo.update.assert_not_called()


class TestManagingAnotherMembersTrigger:
    """A trigger runs its stored prompt with its creator's identity and sandbox,
    so editing, deleting or firing one you did not create needs `agents:edit` -
    not the `agents:run` that only lets you fire the agent as yourself. Without
    this a member who could merely run the agent would edit another member's
    trigger prompt (a writable field) into exfiltrating that member's per-user
    files on the next fire (Codex security P2, #537)."""

    async def test_a_non_creator_without_agents_edit_cannot_reach_it(self):
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id, created_by_user_id=uuid.uuid4())
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=False)),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            with pytest.raises(NotFoundError):
                await service.delete(_ctx(), agent.id, trigger.id)
            repo.delete.assert_not_called()

    async def test_a_non_creator_with_agents_edit_may_manage_it(self):
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id, created_by_user_id=uuid.uuid4())
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            await service.delete(_ctx(), agent.id, trigger.id)
        repo.delete.assert_awaited_once_with(service.db, trigger)

    async def test_the_creator_manages_their_own_without_the_edit_gate(self):
        """The creator built the trigger on `agents:run`; the `agents:edit` gate
        is only reached for someone else's row, so it is never consulted here."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id, created_by_user_id=_CALLER)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock()) as resolve,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.get_by_id = AsyncMock(return_value=repo.get.return_value)
            repo.delete = AsyncMock()
            await service.delete(_ctx(), agent.id, trigger.id)
        resolve.assert_not_awaited()


queued_scopes: list[uuid.UUID | None] = []
"""The organization each fire `queued_fires` recorded was queued under, in order."""


@pytest.fixture(autouse=True)
def queued_fires(monkeypatch: pytest.MonkeyPatch) -> list[FireTrigger]:
    """Every fire the service queued, as the job's payload, in order.

    A fire is a `fire-trigger` job written on the service's session; the tests
    here use a mocked session, so what would have been written is recorded.
    """
    fires: list[FireTrigger] = []
    queued_scopes.clear()

    async def enqueue(_db, task, payload, **options):
        assert task is FIRE_TRIGGER
        fires.append(payload)
        queued_scopes.append(options.get("organization_id"))
        return uuid.uuid4()

    monkeypatch.setattr("app.services.agent_trigger.enqueue", enqueue)
    return fires


@pytest.fixture(autouse=True)
def no_private_chat_behind_a_delivery(monkeypatch: pytest.MonkeyPatch) -> None:
    """A delivery conversation belongs to no chat session unless a test says so.

    The mocked session cannot answer the session lookup a stored answer makes.
    """
    monkeypatch.setattr(
        "app.services.agent_trigger.channel_session_repo.get_for_conversation",
        AsyncMock(return_value=None),
    )


@pytest.fixture
def fired(queued_fires: list[FireTrigger]) -> list[FireTrigger]:
    return queued_fires


@pytest.fixture(autouse=True)
def discard_mocked_live_updates(monkeypatch: pytest.MonkeyPatch) -> None:
    from collections.abc import Coroutine

    def deferred(_db: object, coro: Coroutine[object, object, object], *, name: str) -> None:
        coro.close()

    monkeypatch.setattr("app.services.agent_trigger.spawn_after_commit", deferred)


@pytest.fixture(autouse=True)
def routine_notices(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    """The creator's notification that a routine finished, recorded rather than written.

    It writes through `member_repo` on the service's session, which the tests
    here mock - so what would have been sent is what is asserted.
    """
    notices = AsyncMock()
    notices.budget_paused = AsyncMock()
    monkeypatch.setattr(
        "app.services.agent_trigger.OutcomeService",
        lambda _db: MagicMock(
            resolve_routine_budget=AsyncMock(),
            resolve_routine_failure=AsyncMock(),
            resolve_routine_attention=AsyncMock(),
        ),
    )
    monkeypatch.setattr(
        "app.services.agent_trigger.NotificationService",
        lambda _db: MagicMock(
            routine_finished=notices,
            routine_budget_paused=notices.budget_paused,
            routine_blocked=AsyncMock(),
        ),
    )
    return notices


class TestRunningNow:
    @pytest.mark.parametrize("blocked", [False, True])
    async def test_a_fire_not_queued_needs_a_recorded_outcome(self, blocked: bool) -> None:
        from app.core.exceptions import ConflictError

        agent = _agent()
        trigger = _trigger(agent_id=agent.id)
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch.object(service, "queue_fire", new=AsyncMock(return_value=None)),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.attempt_for_activation = AsyncMock(return_value=object() if blocked else None)
            if blocked:
                accepted = await service.run_now(_ctx(), agent.id, trigger.id)
                assert (
                    accepted.activation_id
                    == repo.attempt_for_activation.await_args.kwargs["activation_id"]
                )
            else:
                with pytest.raises(ConflictError, match="could not be queued"):
                    await service.run_now(_ctx(), agent.id, trigger.id)

    async def test_concurrent_manual_dispatches_return_their_own_activation(self) -> None:
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        queue = AsyncMock(return_value=uuid.uuid4())
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch.object(service, "queue_fire", new=queue),
        ):
            repo.get = AsyncMock(return_value=trigger)
            first, second = await asyncio.gather(
                service.run_now(_ctx(), agent.id, trigger.id),
                service.run_now(_ctx(), agent.id, trigger.id),
            )
        assert first.trigger is second.trigger is trigger
        assert first.activation_id != second.activation_id
        assert {call.kwargs["activation_id"] for call in queue.await_args_list} == {
            first.activation_id,
            second.activation_id,
        }

    @pytest.mark.security
    async def test_running_now_demands_permission_to_run_the_agent(self, fired):
        """The same floor as scheduling it - `agents:run` on the agent, per row."""
        agent = _agent()
        service = _service(agent)
        trigger = _trigger(agent_id=agent.id)
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.get = AsyncMock(return_value=trigger)
            await service.run_now(_ctx(), agent.id, trigger.id)
        assert service.agents.get.call_args.kwargs["perm"].value == "agents:run"

    async def test_running_now_answers_before_the_run_it_queues(self, fired):
        """#658: the fire is queued, not awaited inside the request.

        Nothing has run by the time the caller is answered; a worker runs the job
        once the session commits.
        """
        agent = _agent()
        service = _service(agent)
        service.fire = AsyncMock()
        trigger = _trigger(agent_id=agent.id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.get = AsyncMock(return_value=trigger)
            await service.run_now(_ctx(), agent.id, trigger.id)
            service.fire.assert_not_awaited()
        assert [fire.trigger_id for fire in fired] == [trigger.id]

    async def test_running_now_fires_without_rescheduling(self, fired):
        """A manual fire is one extra run, not a reschedule - next_fire_at stands."""
        agent = _agent()
        service = _service(agent)
        original_next = datetime(202…49736 tokens truncated…t(self):
        trigger = _trigger(answer_to="conversation", delivery_conversation_id=uuid.uuid4())
        service = _service(_agent(agent_id=trigger.agent_id))
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock(return_value=trigger)
            await service.update(
                _ctx(), trigger.agent_id, trigger.id, TriggerUpdate(answer_to="primary")
            )

        assert repo.update.call_args.kwargs["update_data"]["delivery_conversation_id"] is None

    @pytest.mark.security
    async def test_somebody_elses_edit_of_where_it_is_delivered_ends_its_acting_as_the_creator(
        self,
    ):
        trigger = _trigger(runs_as_creator=True)
        other = AuthContext(user_id=uuid.uuid4(), organization_id=_ORG, role=OrgRoleName.OWNER)
        changes = {"answer_to": "run_log"}

        AgentTriggerService._guard_acting_as_creator(other, trigger, changes)

        assert changes["runs_as_creator"] is False

    def test_the_schema_refuses_a_null_answer_destination_on_edit(self):
        with pytest.raises(PydanticValidationError):
            TriggerUpdate.model_validate({"answer_to": None})


class TestARoutinesOwnBudget:
    """A routine can carry a monthly limit of its own, and skips its fires once it is spent (#2575)."""

    @staticmethod
    async def _fire(trigger: MagicMock, spent: dict | None):
        service = _service()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.member_repo") as members,
            patch("app.services.agent_trigger.agent_run_repo") as runs,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
            patch("app.services.agent_runner.AgentRunnerService") as runner_cls,
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            members.get_active = AsyncMock(return_value=None)
            runs.spend_by_trigger_since = AsyncMock(return_value=spent or {})
            await service.fire(trigger.id)
        return runs.spend_by_trigger_since, members.get_active, runner_cls

    async def test_a_spent_routine_skips_its_fire_and_stays_on(self, routine_notices):
        trigger = _trigger(monthly_budget_usd=Decimal("5"))

        spend, members, runner = await self._fire(trigger, {trigger.id: Decimal("5.0")})

        spend.assert_awaited_once()
        members.assert_not_awaited()
        runner.assert_not_called()
        assert trigger.is_active is True, "it starts again on the first, with nothing to resume"
        notice = routine_notices.budget_paused.await_args.kwargs
        assert notice["routine_id"] == trigger.id
        assert notice["owner_user_id"] == trigger.created_by_user_id
        assert notice["spent"] == Decimal("5.0")

    @pytest.mark.security
    async def test_a_routine_with_budget_left_goes_on_to_fire(self):
        trigger = _trigger(monthly_budget_usd=Decimal("5"))

        _, members, _ = await self._fire(trigger, {trigger.id: Decimal("4.99")})

        members.assert_awaited_once()

    async def test_a_routine_that_has_not_spent_anything_is_not_spent(self):
        trigger = _trigger(monthly_budget_usd=Decimal("5"))

        _, members, _ = await self._fire(trigger, {})

        members.assert_awaited_once()

    async def test_a_routine_with_no_limit_of_its_own_asks_nothing(self):
        trigger = _trigger()

        spend, members, _ = await self._fire(trigger, None)

        spend.assert_not_awaited()
        members.assert_awaited_once()

    async def test_the_listings_say_what_was_spent_and_whether_it_is_all_of_it(self):
        agent = _agent()
        service = _service(agent)
        spent_row = _trigger(monthly_budget_usd=Decimal("2"), agent_id=agent.id)
        fresh_row = _trigger(monthly_budget_usd=Decimal("2"), agent_id=agent.id)
        plain_row = _trigger(agent_id=agent.id)
        rows = [spent_row, fresh_row, plain_row]
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_run_repo") as runs,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
            patch("app.services.agent_trigger.TriggerRead.model_validate") as validate,
        ):
            repo.list_for_agent = AsyncMock(return_value=rows)
            runs.spend_by_trigger_since = AsyncMock(return_value={spent_row.id: Decimal("2.5")})
            validate.side_effect = lambda row: SimpleNamespace(
                spent_this_month=None, paused_for_budget=False, can_manage=False
            )
            reads = await service.list_for_agent(_ctx(), agent.id)

        assert [(r.spent_this_month, r.paused_for_budget) for r in reads] == [
            (Decimal("2.5"), True),
            (Decimal(0), False),
            (None, False),
        ]
        assert runs.spend_by_trigger_since.await_args.kwargs["trigger_ids"] == [
            spent_row.id,
            fresh_row.id,
        ]

    @pytest.mark.security
    async def test_no_budgeted_routine_means_no_spend_query(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.agent_run_repo") as runs,
            patch("app.services.agent_trigger.resolve_access", new=AsyncMock(return_value=True)),
        ):
            repo.list_for_agent = AsyncMock(return_value=[])
            runs.spend_by_trigger_since = AsyncMock()
            await service.list_for_agent(_ctx(), agent.id)

        runs.spend_by_trigger_since.assert_not_awaited()

    async def test_the_limit_is_stored_when_the_routine_is_made_and_must_be_positive(self):
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.conversation_repo") as conversations,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.create = AsyncMock(return_value=_trigger())
            conversations.create_conversation = AsyncMock(return_value=MagicMock(id=uuid.uuid4()))
            await service.create(
                _ctx(),
                agent.id,
                TriggerCreate(prompt="x", interval_seconds=600, monthly_budget_usd=Decimal("3")),
            )

        assert repo.create.call_args.kwargs["monthly_budget_usd"] == Decimal("3")
        with pytest.raises(PydanticValidationError):
            TriggerCreate(prompt="x", interval_seconds=600, monthly_budget_usd=Decimal("0"))
        with pytest.raises(PydanticValidationError):
            TriggerUpdate(monthly_budget_usd=Decimal("-1"))


class TestASharedMailbox:
    """Codex on #2195: the organization's Outlook grant reads with
    `Mail.Read.Shared`, so naming a shared mailbox spends the reach of whoever
    consented - and the runs put that mail in a log the trigger's creator reads.
    It takes `mcp:manage`, the permission that connected the account."""

    @staticmethod
    def _outlook_preset(**config: object) -> TriggerCreate:
        return _preset_create(
            portal_key="microsoft",
            preset_key="any_message",
            connection_id=None,
            target=None,
            event_config=config or None,
        )

    async def _create(self, role: str, data: TriggerCreate) -> AsyncMock:
        agent = _agent()
        service = _service(agent)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
            patch("app.services.agent_trigger.portals.get_adapter", return_value=None),
        ):
            repo.create = AsyncMock(
                return_value=_event_trigger(
                    event_source="outlook",
                    event_secret_encrypted=None,
                    secret_key_version=None,
                    delivery_mode="polling",
                    conversation_id=uuid.uuid4(),
                )
            )
            await service.create(_ctx(role), agent.id, data)
        return repo.create

    @pytest.mark.security
    async def test_an_operator_cannot_point_a_trigger_at_a_shared_mailbox(self):
        with pytest.raises(AuthorizationError) as refused:
            await self._create(OrgRoleName.OPERATOR, self._outlook_preset(mailbox="ceo@corp.test"))
        assert refused.value.details["fields"][0]["field"] == "event_config.mailbox"

    async def test_the_connected_accounts_own_mailbox_needs_nothing_more(self):
        created = await self._create(OrgRoleName.OPERATOR, self._outlook_preset())

        created.assert_awaited_once()

    async def test_whoever_may_manage_connections_may_name_one(self):
        created = await self._create(
            OrgRoleName.OWNER, self._outlook_preset(mailbox="ops@corp.test")
        )

        assert created.await_args.kwargs["event_config"]["mailbox"] == "ops@corp.test"

    async def _update(self, role: str, config: dict[str, object]) -> AsyncMock:
        agent = _agent()
        service = _service(agent)
        trigger = _event_trigger(
            agent_id=agent.id,
            event_source="outlook",
            event_config={"mailbox": "ops@corp.test", "folder": "inbox"},
        )
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        ):
            repo.get = AsyncMock(return_value=trigger)
            repo.update = AsyncMock(return_value=trigger)
            await service.update(
                _ctx(role), agent.id, trigger.id, TriggerUpdate(event_config=config)
            )
        return repo.update

    @pytest.mark.security
    async def test_an_operator_cannot_move_a_trigger_to_another_shared_mailbox(self):
        with pytest.raises(AuthorizationError):
            await self._update(OrgRoleName.OPERATOR, {"mailbox": "ceo@corp.test"})

    async def test_an_operator_may_refilter_a_trigger_an_admin_pointed_there(self):
        updated = await self._update(
            OrgRoleName.OPERATOR, {"mailbox": "OPS@corp.test", "subject_contains": "invoice"}
        )

        updated.assert_awaited_once()


class TestPortalReviewRegressions:
    async def test_an_operator_cannot_expand_the_sharepoint_grants_reach(self) -> None:
        data = TriggerCreate(
            trigger_type="event",
            prompt="Watch",
            portal_key="microsoft_files",
            preset_key="any_change",
            event_config={"site_url": "https://acme.sharepoint.com/sites/Executive"},
        )
        with pytest.raises(AuthorizationError):
            await TestASharedMailbox()._create(OrgRoleName.OPERATOR, data)
        created = await TestASharedMailbox()._create(OrgRoleName.OWNER, data)
        assert created.await_args.kwargs["event_config"]["site_url"].endswith("Executive")

    async def test_a_skipped_file_edit_does_not_debounce_an_eligible_change(self) -> None:
        from app.services.portals import PolledEvent

        trigger = _event_trigger(event_source="google_drive", event_config={})
        service = _service()
        service._claim = AsyncMock(return_value=True)
        record: dict[str, str] = {}
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.list_active_for_event_source = AsyncMock(return_value=[trigger])
            skipped = await service.prepare_polled_fires(
                organization_id=_ORG,
                event_source="google_drive",
                events=[
                    PolledEvent(
                        delivery_id="own",
                        payload={"file_id": "doc", "change": "modified", "by_account": True},
                    )
                ],
                announced=record,
            )
            assert skipped == [] and record == {}
            accepted = await service.prepare_polled_fires(
                organization_id=_ORG,
                event_source="google_drive",
                events=[
                    PolledEvent(
                        delivery_id="other",
                        payload={"file_id": "doc", "change": "modified", "by_account": False},
                    )
                ],
                announced=record,
            )
            assert len(accepted) == 1
            repeated = await service.prepare_polled_fires(
                organization_id=_ORG,
                event_source="google_drive",
                events=[
                    PolledEvent(
                        delivery_id="third",
                        payload={"file_id": "doc", "change": "modified", "by_account": False},
                    )
                ],
                announced=record,
            )
            assert repeated == []


@pytest.mark.anyio
async def test_github_app_target_listing_uses_the_installation_grant() -> None:
    service = _service()
    grant = MagicMock(portal_key="github_app", is_enabled=True)
    service.connections.get_org_portal_connection = AsyncMock(return_value=grant)
    service.connections.github_app_access_token = AsyncMock(return_value="installation-token")
    adapter = MagicMock(
        list_preset_targets=AsyncMock(return_value=[PortalTarget(id="acme/api", label="acme/api")])
    )
    with patch("app.services.agent_trigger.portals.get_adapter", return_value=adapter):
        targets = await service.list_portal_targets(
            _ctx(), "github_app", uuid.uuid4(), agent_id=uuid.uuid4()
        )
        assert targets[0].id == "acme/api"
        grant.is_enabled = False
        assert (
            await service.list_portal_targets(
                _ctx(), "github_app", uuid.uuid4(), agent_id=uuid.uuid4()
            )
            == []
        )
    service.connections.github_app_access_token.assert_awaited_once_with(grant)


@pytest.mark.anyio
@pytest.mark.parametrize("stamp", ["invalid", "2026-01-01T00:00:00", "2000-01-01T00:00:00+00:00"])
async def test_a_file_debounce_record_from_an_old_cursor_can_be_recovered(stamp: str) -> None:
    from app.services.portals import PolledEvent

    trigger = _event_trigger(event_source="google_drive", event_config={})
    service = _service()
    service._claim = AsyncMock(return_value=True)
    with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
        repo.list_active_for_event_source = AsyncMock(return_value=[trigger])
        decisions = await service.prepare_polled_fires(
            organization_id=_ORG,
            event_source="google_drive",
            events=[
                PolledEvent(delivery_id="new", payload={"file_id": "doc", "change": "modified"})
            ],
            announced={f"{trigger.id}::doc": stamp},
        )
    assert len(decisions) == 1


@pytest.mark.parametrize("explicit_primary", [False, True])
async def test_a_private_chats_internal_credential_retains_the_requested_delivery(
    explicit_primary: bool,
) -> None:
    source = uuid.uuid4()
    ctx = replace(_ctx(), api_key_id=uuid.uuid4(), source_conversation_id=source)
    agent = _agent()
    service = _service(agent)
    data = TriggerCreate(prompt="Check deployments", interval_seconds=600, runs_as_creator=True)
    if explicit_primary:
        data = data.model_copy(update={"answer_to": "primary"})
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.conversation_repo") as conversations,
        patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
    ):
        repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
        conversations.get_conversation_by_id = AsyncMock(
            return_value=SimpleNamespace(organization_id=ctx.organization_id, user_id=ctx.user_id)
        )
        await service.create(ctx, agent.id, data)
    fields = repo.create.await_args.kwargs
    assert fields["answer_to"] == ("primary" if explicit_primary else "conversation")
    assert fields["delivery_conversation_id"] == (None if explicit_primary else source)
    assert fields["runs_as_creator"] is True


def test_a_routine_end_without_a_time_zone_is_refused() -> None:
    with pytest.raises(PydanticValidationError, match="timezone"):
        TriggerCreate(
            prompt="Check deployments", interval_seconds=600, ends_at="2026-11-03T09:00:00"
        )


async def test_editing_a_routines_conversation_keeps_the_authorized_target() -> None:
    destination = uuid.uuid4()
    trigger = _trigger(answer_to="primary")
    service = _service(_agent(agent_id=trigger.agent_id))
    ctx = _ctx()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
        patch(
            "app.services.agent_trigger.conversation_repo.get_conversation_by_id",
            new=AsyncMock(
                return_value=SimpleNamespace(
                    organization_id=ctx.organization_id, user_id=ctx.user_id
                )
            ),
        ),
    ):
        repo.get = AsyncMock(return_value=trigger)
        repo.update = AsyncMock(return_value=trigger)
        await service.update(
            ctx,
            trigger.agent_id,
            trigger.id,
            TriggerUpdate(answer_to="conversation", delivery_conversation_id=destination),
        )
    assert repo.update.await_args.kwargs["update_data"]["delivery_conversation_id"] == destination


@pytest.mark.parametrize("kind", ["publisher", "schedule", "event", "routine"])
def test_a_background_actor_is_not_the_person_granting_standing_authority(kind: str) -> None:
    ctx = _ctx()
    if kind == "publisher":
        ctx = replace(ctx, subject_is_publisher_fallback=True)
    if kind == "schedule":
        ctx = replace(ctx, fired_as_creator="schedule")
    if kind == "event":
        ctx = replace(ctx, fired_as_creator="event")
    if kind == "routine":
        ctx = replace(ctx, routine_id=uuid.uuid4())
    assert not _acts_as_themselves(ctx, _CALLER)


@pytest.mark.security
@pytest.mark.parametrize("refusal", [AuthorizationError, NotFoundError])
async def test_a_completed_routine_does_not_post_after_source_chat_access_is_revoked(refusal):
    trigger = _trigger(answer_to="conversation", delivery_conversation_id=uuid.uuid4())
    service = _service()
    with (
        patch(
            "app.services.agent_trigger.agent_trigger_repo.get_by_id",
            new=AsyncMock(return_value=trigger),
        ),
        patch(
            "app.services.agent_trigger.member_repo.get_active",
            new=AsyncMock(return_value=MagicMock(role="member")),
        ),
        patch("app.services.agent_trigger.ConversationService") as access,
        patch(
            "app.services.agent_trigger.conversation_repo.get_conversation_by_id",
            new=AsyncMock(
                return_value=MagicMock(
                    is_archived=False,
                    organization_id=trigger.organization_id,
                    user_id=trigger.created_by_user_id,
                )
            ),
        ),
        patch(
            "app.services.agent_trigger.conversation_repo.create_message", new=AsyncMock()
        ) as post,
    ):
        access.return_value.get_conversation = AsyncMock(side_effect=refusal(message="Access lost"))
        delivery = await service._deliver(trigger, agent=_agent(), run=MagicMock(), answer="Done")
    assert delivery.status == "unavailable"
    post.assert_not_awaited()
    options = access.return_value.get_conversation.call_args.kwargs
    assert options["ctx"].role == "member"
    assert options["ctx"].subject_is_publisher_fallback is False
    assert options["for_write"] and options["turn"]


async def test_console_delivery_without_a_creator_is_unavailable():
    delivery = await _service()._deliver(
        _trigger(answer_to="primary", created_by_user_id=None),
        agent=_agent(),
        run=MagicMock(),
        answer="Done",
    )
    assert delivery.status == "unavailable"


async def test_delivery_does_not_hide_a_failure_before_its_savepoint_opens():
    from sqlalchemy.exc import SQLAlchemyError

    service = _service()
    service.db.is_active = False
    service.db.begin_nested.side_effect = SQLAlchemyError("outer transaction failed")
    with pytest.raises(SQLAlchemyError):
        await service._deliver(
            _trigger(answer_to="primary"), agent=_agent(), run=MagicMock(), answer="Done"
        )


@pytest.fixture(autouse=True)
def device_waits_are_separate_from_existing_trigger_unit_contracts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "app.services.agent_trigger.agent_trigger_repo.get_by_id", AsyncMock(return_value=None)
    )
    monkeypatch.setattr(
        "app.services.agent_trigger.device_wait_repo.get", AsyncMock(return_value=None)
    )
    monkeypatch.setattr(
        "app.services.agent_trigger.device_wait_repo.cancel_for_trigger", AsyncMock()
    )


@pytest.mark.parametrize("active", [False, True])
async def test_create_can_remain_paused_until_native_routine_consent(active: bool) -> None:
    service = _service()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
    ):
        repo.create = AsyncMock(return_value=_trigger(conversation_id=uuid.uuid4()))
        await service.create(
            _ctx(), uuid.uuid4(), _interval().model_copy(update={"is_active": active})
        )
    assert repo.create.await_args.kwargs["is_active"] is active


async def test_legacy_inbox_mode_never_parses_or_publishes_the_display_answer():
    service = _service()
    delivered = await service._deliver(
        _trigger(result_mode="inbox", answer_to="primary"),
        agent=_agent(),
        run=MagicMock(routine_policy={"result_mode": "inbox"}),
        answer="```json\n{not a transport payload}\n```",
    )
    assert delivered.status == "run_log"
    assert delivered.conversation_id is None


@pytest.mark.parametrize("mode", [None, "invalid"])
async def test_invalid_or_null_routine_result_policy_is_refused(mode):
    with pytest.raises(PydanticValidationError):
        TriggerUpdate.model_validate({"result_mode": mode})


@pytest.mark.parametrize("reason", ["sources", "platform_identity"])
async def test_unavailable_sources_save_a_paused_routine_without_losing_its_schedule(reason):
    from app.services.routine_sources import PlatformRoutineIdentityRequired, RoutineSourcesRequired

    agent = _agent()
    service = _service(agent)
    refusal = RoutineSourcesRequired if reason == "sources" else PlatformRoutineIdentityRequired
    service.sources.initial.side_effect = refusal(details={"unavailable_sources": ["notion"]})
    trigger = _trigger(agent_id=agent.id)
    service._run_log = AsyncMock()
    with (
        patch(
            "app.services.agent_trigger.agent_trigger_repo.create", AsyncMock(return_value=trigger)
        ),
        patch("app.services.agent_trigger.record_audit", AsyncMock()),
    ):
        result = await service.create(_ctx(), agent.id, _interval(interval_seconds=900))
    assert result is trigger and trigger.is_active is False
    assert trigger.approved_sources == {
        "pending_review": True,
        "mode": "follow_agent",
        "unavailable_sources": ["notion"],
        "reason": refusal.code,
    }
    assert trigger.next_fire_at is not None and trigger.prompt == "summarise the day"


@pytest.mark.security
async def test_a_pending_source_setup_cannot_be_activated_before_review():
    from app.services.routine_sources import RoutineSourcesRequired

    agent = _agent()
    service = _service(agent)
    trigger = _trigger(agent_id=agent.id, setup_required=True, setup_issues=["notion"])
    with (
        patch("app.services.agent_trigger.agent_trigger_repo.get", AsyncMock(return_value=trigger)),
        pytest.raises(RoutineSourcesRequired, match="schedule and prompt are saved"),
    ):
        await service.update(_ctx(), agent.id, trigger.id, TriggerUpdate(is_active=True))


def test_pending_source_metadata_is_safe_and_readable_without_a_migration():
    from app.db.models.agent_trigger import AgentTrigger

    trigger = AgentTrigger(
        approved_sources={
            "pending_review": True,
            "unavailable_sources": ["Notion", {"unsafe": "ignored"}],
        }
    )
    assert trigger.setup_required and trigger.setup_issues == ["Notion"]
    trigger.approved_sources = {"id": str(uuid.uuid4())}
    assert not trigger.setup_required and trigger.setup_issues == []
    trigger.approved_sources = {"pending_review": True, "unavailable_sources": "malformed"}
    assert trigger.setup_issues == []


@pytest.mark.security
async def test_linear_secret_rotation_does_not_replace_provider_secret():
    agent = _agent()
    service = _service(agent)
    trigger = _event_trigger(agent_id=agent.id, event_source="linear", delivery_mode="manual")
    with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
        repo.get = AsyncMock(return_value=trigger)
        repo.update = AsyncMock()
        with pytest.raises(BadRequestError, match="recreate the Linear trigger"):
            await service.rotate_secret(_ctx(), agent.id, trigger.id)
        repo.update.assert_not_called()


@pytest.mark.security
async def test_linear_trigger_create_seals_the_supplied_secret_without_revealing_it():
    agent = _agent()
    service = _service(agent)
    trigger = _event_trigger(agent_id=agent.id, event_source="linear", conversation_id=uuid.uuid4())
    data = TriggerCreate(
        prompt="triage",
        trigger_type="event",
        event_source="linear",
        event_secret=_SIGNING_SECRET,
        event_config={"event_types": ["Issue"], "actions": ["create"]},
    )
    audit = AsyncMock()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch(
            "app.services.agent_trigger.seal",
            return_value=MagicMock(ciphertext="CT", key_version=1),
        ) as seal_fn,
        patch("app.services.agent_trigger.record_audit", new=audit),
    ):
        repo.create = AsyncMock(return_value=trigger)
        created = await service.create(_ctx(), agent.id, data)
    assert seal_fn.call_args.args[0] == _SIGNING_SECRET
    assert repo.create.call_args.kwargs["event_secret_encrypted"] == "CT"
    assert repo.create.call_args.kwargs["event_source"] == "linear"
    assert created.reveal_secret is None
    assert _SIGNING_SECRET not in str(audit.call_args.kwargs["details"])


async def test_linear_signed_matching_delivery_produces_a_decision():
    import hashlib
    import hmac
    import json
    import time

    service = _service()
    trigger = _event_trigger(event_source="linear", event_config={"event_types": ["Issue"]})
    body = json.dumps(
        {"webhookTimestamp": int(time.time() * 1000), "type": "Issue", "action": "create"}
    ).encode()
    signature = hmac.new(_SIGNING_SECRET.encode(), body, hashlib.sha256).hexdigest()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.unseal", return_value=_SIGNING_SECRET),
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        repo.claim_webhook_delivery = AsyncMock(return_value=True)
        decision = await service.prepare_event_fire(
            "linear", trigger.id, body=body, headers={"linear-signature": signature}
        )
    assert decision is not None
    assert decision.trigger_id == trigger.id
    assert "Issue" in decision.event_context


async def test_explicit_setup_review_stays_pending_even_when_initial_sources_are_available():
    agent = _agent()
    service = _service(agent)
    trigger = _trigger(agent_id=agent.id)
    service._run_log = AsyncMock()
    with (
        patch(
            "app.services.agent_trigger.agent_trigger_repo.create", AsyncMock(return_value=trigger)
        ),
        patch("app.services.agent_trigger.record_audit", AsyncMock()),
    ):
        created = await service.create(
            _ctx(), agent.id, _interval().model_copy(update={"review_before_activation": True})
        )
    assert created.is_active is False
    assert created.approved_sources == {
        "pending_review": True,
        "mode": "follow_agent",
        "unavailable_sources": [],
    }


class TestReusableSourceRoutine:
    @pytest.mark.security
    async def test_source_create_uses_shared_credentials_and_saves_a_literal_prompt(self):
        source_id = uuid.uuid4()
        agent = _agent()
        service = _service(agent)
        trigger = _event_trigger(agent_id=agent.id, source_id=source_id)
        with (
            patch("app.services.event_sources.EventSourceService") as sources,
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
            patch.object(service, "_run_log", new=AsyncMock()),
            patch("app.services.agent_trigger.seal") as seal_secret,
        ):
            sources.return_value.require_use = AsyncMock(
                return_value=SimpleNamespace(provider="github")
            )
            sources.return_value.bind_routine = AsyncMock()
            repo.create = AsyncMock(return_value=trigger)
            await service.create(
                _ctx(),
                agent.id,
                TriggerCreate(
                    trigger_type="event",
                    source_id=source_id,
                    prompt="Review {{issue.title}}",
                ),
            )
        fields = repo.create.await_args.kwargs
        assert fields["source_id"] == source_id
        assert fields["event_source"] == "github"
        assert fields["prompt"] == "Review {{issue.title}}"
        assert fields["event_secret_encrypted"] is None
        assert fields["secret_key_version"] is None
        seal_secret.assert_not_called()
        sources.return_value.bind_routine.assert_awaited_once_with(_ctx(), source_id, trigger.id)

    @pytest.mark.parametrize("result_mode", ["inbox", "report"])
    async def test_source_fires_with_literal_prompt_and_fenced_event_context(
        self, result_mode, monkeypatch
    ):
        agent = _agent()
        service = _service(agent)
        source_id = uuid.uuid4()
        use_source = AsyncMock(return_value=SimpleNamespace(is_active=True))
        monkeypatch.setattr("app.services.event_sources.EventSourceService.require_use", use_source)
        trigger = _event_trigger(
            source_id=source_id,
            agent_id=agent.id,
            prompt="Review {{issue.title}}",
            result_mode=result_mode,
        )
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.member_repo") as members,
            patch("app.services.agent_trigger.conversation_repo") as conversations,
            patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
            patch("app.services.agent_runner.AgentRunnerService") as runner,
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            members.get_active = AsyncMock(return_value=MagicMock(role=OrgRoleName.OWNER))
            conversations.create_conversation = AsyncMock(return_value=MagicMock(id=uuid.uuid4()))
            runner.return_value.execute = AsyncMock(
                return_value=("done", MagicMock(id=uuid.uuid4(), status=RunStatus.COMPLETED.value))
            )
            await service.fire(
                trigger.id,
                event_context="clipped context",
                event_source_id=source_id,
            )
        assert use_source.await_args.args[1] == source_id
        message = runner.return_value.execute.await_args.args[2]
        assert message.startswith("Review {{issue.title}}\n\n")
        assert "<event_content>\nclipped context\n</event_content>" in message
        if result_mode == "inbox":
            # The inbox result mode appends the publishing instructions after
            # the fenced event context; the fence is inside, not at the end.
            assert message.endswith(ROUTINE_RESULT_INSTRUCTIONS)
        else:
            assert message.endswith("<event_content>\nclipped context\n</event_content>")
        assert runner.return_value.execute.await_args.kwargs["public_origin"] is True

    @pytest.mark.security
    async def test_revoked_source_use_stops_queued_execution(self):
        service = _service()
        source_id = uuid.uuid4()
        trigger = _event_trigger(source_id=source_id)
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.member_repo") as members,
            patch("app.services.event_sources.EventSourceService") as sources,
            patch("app.services.agent_runner.AgentRunnerService") as runner,
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            members.get_active = AsyncMock(return_value=MagicMock(role=OrgRoleName.OWNER))
            sources.return_value.require_use = AsyncMock(
                side_effect=NotFoundError(message="Source not found")
            )
            await service.fire(trigger.id, event_context="event", event_source_id=source_id)
        runner.assert_not_called()
        assert service._record_attempt.await_args.kwargs["reason"] == "source_review_required"

    async def test_shared_delivery_queues_bounded_event_context_with_stable_activation(
        self, queued_fires
    ):
        service = _service()
        source_id, delivery_id = uuid.uuid4(), uuid.uuid4()
        trigger = _event_trigger(source_id=source_id, event_source="webhook", event_config={})
        body = {"padding": "x" * 3000, "issue": {"title": "late field"}}
        with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
            repo.get_by_id = AsyncMock(return_value=trigger)
            await service.fire_source_delivery(
                trigger.id,
                source_id=source_id,
                source_policy_id=_source_policy().id,
                body=body,
                delivery_id=delivery_id,
                organization_id=_ORG,
            )
        assert queued_fires[0].event_context is not None
        assert "padding" in queued_fires[0].event_context
        assert "late field" not in queued_fires[0].event_context
        assert queued_fires[0].event_source_id == source_id
        assert queued_fires[0].activation_id == uuid.uuid5(delivery_id, str(trigger.id))

    @pytest.mark.security
    @pytest.mark.parametrize("changed", ["source", "organization", "paused", "filter"])
    async def test_shared_delivery_does_not_queue_a_mismatched_subscriber(
        self, changed, queued_fires
    ):
        source_id = uuid.uuid4()
        trigger = _event_trigger(source_id=source_id)
        if changed == "source":
            trigger.source_id = uuid.uuid4()
        elif changed == "organization":
            trigger.organization_id = uuid.uuid4()
        elif changed == "paused":
            trigger.is_active = False
        service = _service()
        service._creator_context = AsyncMock(return_value=_ctx())
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.event_sources.EventSourceService.require_use", AsyncMock()),
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.record_filtered_event = AsyncMock()
            result = await service.fire_source_delivery(
                trigger.id,
                source_id=source_id,
                source_policy_id=_source_policy().id,
                body={},
                delivery_id=uuid.uuid4(),
                organization_id=_ORG,
            )
        assert result is None
        assert queued_fires == []
        assert repo.record_filtered_event.await_count == (changed == "filter")
        assert service.sources.current.await_count == (changed == "filter")
        service.sources.require_current.assert_not_awaited()


async def test_pausing_source_after_routine_queue_stops_event_before_agent_call():
    source_id = uuid.uuid4()
    trigger = _event_trigger(source_id=source_id)
    service = _service()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.member_repo") as members,
        patch("app.services.event_sources.EventSourceService") as sources,
        patch("app.services.agent_runner.AgentRunnerService") as runner,
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        members.get_active = AsyncMock(return_value=MagicMock(role=OrgRoleName.OWNER))
        sources.return_value.require_use = AsyncMock(return_value=SimpleNamespace(is_active=False))
        await service.fire(
            trigger.id, event_context="received before pause", event_source_id=source_id
        )
    runner.assert_not_called()
    assert service._record_attempt.await_args.kwargs["reason"] == "source_review_required"


@pytest.mark.parametrize("configuration", ["wrong_provider", "invalid_filter"])
async def test_source_routine_creation_refuses_configuration_for_another_provider(configuration):
    service = _service()
    source_id = uuid.uuid4()
    data = TriggerCreate(
        prompt="Review the event",
        trigger_type="event",
        source_id=source_id,
        event_source="webhook" if configuration == "wrong_provider" else None,
        event_config={"unknown": True} if configuration == "invalid_filter" else None,
    )
    with (
        patch("app.services.event_sources.EventSourceService") as sources,
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
    ):
        sources.return_value.require_use = AsyncMock(
            return_value=SimpleNamespace(provider="github")
        )
        repo.create = AsyncMock()
        error = BadRequestError if configuration == "wrong_provider" else ValidationError
        with pytest.raises(error):
            await service.create(_ctx(), uuid.uuid4(), data)
        repo.create.assert_not_awaited()


@pytest.mark.parametrize("change", ["scheduled_source", "clear_source", "legacy_source"])
async def test_routine_edits_refuse_source_without_a_usable_event_endpoint(change):
    service = _service()
    trigger = _trigger() if change.startswith("scheduled") else _event_trigger()
    trigger.source_id = uuid.uuid4() if change == "clear_source" else None
    data = TriggerUpdate(source_id=None if change == "clear_source" else uuid.uuid4())
    with patch("app.services.agent_trigger.agent_trigger_repo") as repo:
        repo.get = AsyncMock(return_value=trigger)
        repo.update = AsyncMock()
        service.agents.get.return_value = _agent(agent_id=trigger.agent_id)
        with pytest.raises(BadRequestError):
            await service.update(_ctx(), trigger.agent_id, trigger.id, data)
        repo.update.assert_not_awaited()


@pytest.mark.parametrize(("same_source", "pending"), [(False, False), (True, False), (False, True)])
async def test_routine_source_edit_retires_consent_only_when_the_source_changes(
    same_source, pending
):
    source_id = uuid.uuid4()
    trigger = _event_trigger(source_id=source_id, event_source="webhook", event_config={})
    if pending:
        trigger.setup_required = True
        trigger.is_active = False
        trigger.approved_sources = {"pending_review": True, "unavailable_sources": ["Mailbox"]}
    prior_review = trigger.approved_sources
    selected_id = source_id if same_source else uuid.uuid4()
    service = _service(_agent(agent_id=trigger.agent_id))

    async def update(_db, *, trigger, update_data):
        for key, value in update_data.items():
            setattr(trigger, key, value)
        return trigger

    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.event_sources.EventSourceService") as sources,
        patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
    ):
        repo.get = AsyncMock(return_value=trigger)
        repo.update = AsyncMock(side_effect=update)
        sources.return_value.require_use = AsyncMock(
            return_value=SimpleNamespace(id=selected_id, provider="webhook")
        )
        sources.return_value.bind_routine = AsyncMock()
        await service.update(
            _ctx(), trigger.agent_id, trigger.id, TriggerUpdate(source_id=selected_id)
        )
    assert trigger.source_id == selected_id
    assert trigger.event_source == "webhook"
    sources.return_value.bind_routine.assert_awaited_once_with(_ctx(), selected_id, trigger.id)
    assert trigger.is_active is same_source
    assert trigger.approved_sources == (
        prior_review
        if same_source or pending
        else {"pending_review": True, "mode": "restricted", "unavailable_sources": []}
    )


@pytest.mark.security
async def test_shared_routine_cannot_rotate_an_unrelated_dedicated_secret():
    trigger = _event_trigger(source_id=uuid.uuid4())
    service = _service(_agent(agent_id=trigger.agent_id))
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.seal") as sealed,
    ):
        repo.get = AsyncMock(return_value=trigger)
        with pytest.raises(BadRequestError, match="Manage credentials on the event source"):
            await service.rotate_secret(_ctx(), trigger.agent_id, trigger.id)
    sealed.assert_not_called()


async def test_shared_routine_throttle_queues_no_agent_run(queued_fires):
    from app.core.exceptions import RateLimitError

    trigger = _event_trigger(source_id=uuid.uuid4(), event_source="webhook", event_config={})
    service = _service()
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch(
            "app.services.agent_trigger.rate_limit.trigger_delivery_allowed",
            new=AsyncMock(return_value=SimpleNamespace(allowed=False, retry_after_seconds=20)),
        ),
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        with pytest.raises(RateLimitError) as error:
            await service.fire_source_delivery(
                trigger.id,
                source_id=trigger.source_id,
                source_policy_id=_source_policy().id,
                body={},
                delivery_id=uuid.uuid4(),
                organization_id=_ORG,
            )
    assert error.value.details["retry_after_seconds"] == 20
    assert queued_fires == []


@pytest.mark.security
@pytest.mark.parametrize("removed", [False, True])
async def test_queued_routine_event_cannot_run_after_its_source_was_replaced_or_removed(removed):
    source_id = uuid.uuid4()
    trigger = _event_trigger(source_id=None if removed else uuid.uuid4())
    service = _service(_agent(agent_id=trigger.agent_id))
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.member_repo") as members,
        patch("app.services.agent_runner.AgentRunnerService") as runner,
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        members.get_active = AsyncMock(return_value=MagicMock(role=OrgRoleName.OWNER))
        await service.fire(trigger.id, event_context="event", event_source_id=source_id)
    runner.assert_not_called()
    assert service._record_attempt.await_args.kwargs["reason"] == "source_review_required"


@pytest.mark.security
def test_source_edits_end_another_members_creator_consent():
    trigger = _event_trigger(created_by_user_id=uuid.uuid4(), runs_as_creator=True)
    changes = {"source_id": uuid.uuid4()}
    AgentTriggerService._guard_acting_as_creator(_ctx(), trigger, changes)
    assert changes["runs_as_creator"] is False


@pytest.mark.security
def test_source_edits_change_the_action_consent_fingerprint():
    from app.services.routine_actions import action_intent

    trigger = _event_trigger()
    original = action_intent(trigger)
    trigger.source_id = uuid.uuid4()
    assert action_intent(trigger) != original


@pytest.mark.parametrize("failure", ["paused_source", "lost_source_access"])
async def test_a_waited_source_refusal_settles_its_activation_before_model_execution(failure):
    from app.schemas.local_target import LocalTarget
    from app.services.routine_actions import activation_intent
    from app.services.routine_sources import RoutineSourcesRequired

    source_id = uuid.uuid4()
    target = LocalTarget(
        folder="/work",
        mode="read_only",
        device_id=uuid.uuid4(),
        routine_grant=uuid.uuid4(),
        operations={"read": True, "write": False, "execute": False},
    )
    trigger = _event_trigger(
        source_id=source_id,
        prompt="Inspect the event",
        runs_as_creator=True,
        local_target=target.model_dump(mode="json"),
    )
    activation_id = uuid.uuid4()
    wait = SimpleNamespace(
        trigger_id=trigger.id,
        organization_id=_ORG,
        user_id=_CALLER,
        status="waiting",
        intent_hash=activation_intent(trigger),
        event_context="Delivery received",
        event_source_id=source_id,
    )
    service = _service(_agent(agent_id=trigger.agent_id))
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.member_repo") as members,
        patch("app.services.agent_trigger.follow_signed_in_session", new=AsyncMock()),
        patch("app.services.agent_trigger.local_scope"),
        patch("app.services.agent_trigger.local_device_ready", new=AsyncMock()),
        patch("app.services.agent_trigger.device_wait_repo.get", new=AsyncMock(return_value=wait)),
        patch("app.services.agent_trigger.device_wait_repo.settle", new=AsyncMock()) as settle,
        patch("app.services.event_sources.EventSourceService") as sources,
        patch("app.services.notifications.NotificationService.routine_blocked", new=AsyncMock()),
        patch("app.services.agent_runner.AgentRunnerService") as runner,
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        members.get_active = AsyncMock(return_value=MagicMock(role=OrgRoleName.OWNER))
        sources.return_value.require_use = AsyncMock(return_value=SimpleNamespace(is_active=False))
        if failure == "lost_source_access":
            service.sources.require_current.side_effect = RoutineSourcesRequired()
        await service.fire(trigger.id, activation_id=activation_id)
    runner.assert_not_called()
    assert service._record_attempt.await_args.kwargs["reason"] == "source_review_required"
    settle.assert_awaited_once_with(
        service.db,
        activation_id=activation_id,
        status="cancelled",
        reason="routine_changed",
        **({"trigger_id": trigger.id} if failure == "lost_source_access" else {}),
    )


class TestGithubFilteredEventDiagnostics:
    @pytest.mark.parametrize("policy", ["members", "contributors"])
    async def test_a_signed_filtered_delivery_keeps_only_bounded_metadata(
        self, policy: str
    ) -> None:
        service = _service()
        trigger = _event_trigger(event_config={"authors": policy})
        body = json.dumps(
            {
                "action": "opened",
                "issue": {"author_association": "NONE", "body": "private issue text"},
            }
        ).encode()
        headers = {
            "x-github-event": "issues",
            "x-hub-signature-256": "sha256="
            + hmac.new(b"secret", body, hashlib.sha256).hexdigest(),
        }
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.unseal", return_value="secret"),
            patch(
                "app.services.agent_trigger.rate_limit.trigger_delivery_allowed", AsyncMock()
            ) as allowance,
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.record_filtered_event = AsyncMock()
            assert (
                await service.prepare_event_fire("github", trigger.id, body=body, headers=headers)
                is None
            )
        allowance.assert_not_awaited()
        diagnostic = repo.record_filtered_event.await_args.kwargs["diagnostic"].model_dump(
            mode="json"
        )
        assert set(diagnostic) == {"received_at", "reason", "authors"}
        assert diagnostic["reason"] == "author"
        assert diagnostic["authors"] == policy
        assert datetime.fromisoformat(diagnostic["received_at"]).tzinfo is not None
        assert "private issue text" not in json.dumps(diagnostic)
        assert trigger.last_fired_at is None

    @pytest.mark.security
    async def test_a_stale_source_cannot_record_a_filtered_delivery(self) -> None:
        service = _service()
        service._polled_source_current = AsyncMock(return_value=False)
        trigger = _event_trigger(event_config={"authors": "members"})
        body = json.dumps({"action": "opened", "issue": {"author_association": "NONE"}}).encode()
        headers = {
            "x-github-event": "issues",
            "x-hub-signature-256": "sha256="
            + hmac.new(b"secret", body, hashlib.sha256).hexdigest(),
        }
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.unseal", return_value="secret"),
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.record_filtered_event = AsyncMock()
            assert (
                await service.prepare_event_fire("github", trigger.id, body=body, headers=headers)
                is None
            )
            repo.record_filtered_event.assert_not_awaited()

    @pytest.mark.security
    async def test_a_forged_delivery_cannot_write_diagnostics(self) -> None:
        service = _service()
        trigger = _event_trigger()
        with (
            patch("app.services.agent_trigger.agent_trigger_repo") as repo,
            patch("app.services.agent_trigger.unseal", return_value="secret"),
        ):
            repo.get_by_id = AsyncMock(return_value=trigger)
            repo.update = AsyncMock()
            with pytest.raises(AuthorizationError):
                await service.prepare_event_fire("github", trigger.id, body=b"{}", headers={})
            repo.update.assert_not_awaited()

    async def test_only_the_latest_snapshot_is_returned_to_its_owner(self) -> None:
        agent = _agent()
        trigger = _event_trigger(
            agent_id=agent.id,
            last_filtered_event={
                "received_at": "2026-11-17T09:00:00Z",
                "reason": "author",
                "authors": "members",
            },
        )
        service = _service(agent)
        with patch(
            "app.services.agent_trigger.agent_trigger_repo.get", AsyncMock(return_value=trigger)
        ) as get:
            result = await service.filtered_event(_ctx(), agent.id, trigger.id)
        assert result.last_event is not None
        assert result.last_event.reason == "author"
        assert get.await_args.kwargs["organization_id"] == _ORG
        assert "last_filtered_event" not in TriggerRead.model_fields

    async def test_an_existing_routine_has_no_diagnostic(self) -> None:
        agent = _agent()
        trigger = _event_trigger(agent_id=agent.id)
        with patch(
            "app.services.agent_trigger.agent_trigger_repo.get", AsyncMock(return_value=trigger)
        ):
            result = await _service(agent).filtered_event(_ctx(), agent.id, trigger.id)
        assert result.last_event is None

    @pytest.mark.security
    @pytest.mark.parametrize("case", ["other_owner", "other_agent", "other_tenant", "no_subject"])
    async def test_diagnostics_do_not_leak_to_other_viewers(self, case: str) -> None:
        agent = _agent()
        trigger = _event_trigger(agent_id=agent.id)
        ctx = _ctx()
        if case == "other_owner":
            trigger.created_by_user_id = uuid.uuid4()
        elif case == "other_agent":
            trigger.agent_id = uuid.uuid4()
        elif case == "other_tenant":
            trigger = None  # The tenant-scoped repository lookup finds no row.
        else:
            ctx = AuthContext(user_id=None, organization_id=_ORG, role=OrgRoleName.OWNER)
        with (
            patch(
                "app.services.agent_trigger.agent_trigger_repo.get", AsyncMock(return_value=trigger)
            ),
            pytest.raises(NotFoundError),
        ):
            await _service(agent).filtered_event(ctx, agent.id, uuid.uuid4())


@pytest.fixture(autouse=True)
def organization_model_surface(monkeypatch: pytest.MonkeyPatch) -> None:
    """This suite's fake registry represents an organization-key agent."""
    monkeypatch.setattr("app.services.agent_trigger.require_organization_agent", AsyncMock())


async def test_github_filter_diagnostics_never_inspect_a_different_event_source() -> None:
    service = _service()
    trigger = _trigger(event_source="webhook")
    with (
        patch("app.services.agent_trigger.trigger_events.github_filter_reason") as reason,
        patch(
            "app.services.agent_trigger.agent_trigger_repo.record_filtered_event", AsyncMock()
        ) as store,
    ):
        await service._record_filtered_event(trigger, {}, {})
    reason.assert_not_called()
    store.assert_not_awaited()


async def test_deleting_a_departed_creators_routine_does_not_recreate_personal_context():
    agent = _agent()
    service = _service(agent)
    trigger = _trigger(agent_id=agent.id)
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch(
            "app.services.agent_trigger.member_repo.get_active", new=AsyncMock(return_value=None)
        ),
        patch("app.repositories.personal_context.save", new=AsyncMock()) as remember,
        patch(
            "app.services.proactive.ProactiveService.queue_context_change", new=AsyncMock()
        ) as queue,
        patch("app.services.agent_trigger.record_audit", new=AsyncMock()),
    ):
        repo.get = AsyncMock(return_value=trigger)
        repo.get_by_id = AsyncMock(return_value=trigger)
        repo.delete = AsyncMock()
        await service.delete(_ctx(), agent.id, trigger.id)
    repo.delete.assert_awaited_once_with(service.db, trigger)
    remember.assert_not_awaited()
    queue.assert_not_awaited()


@pytest.mark.parametrize("cancelled", [False, True])
async def test_failed_fire_releases_its_lease_after_rollback_in_an_independent_transaction(
    cancelled,
):
    service = _service()
    trigger = _trigger()
    ticket = datetime.now(UTC)
    failure = asyncio.CancelledError() if cancelled else RuntimeError("delivery failed")
    service._fire_loaded = AsyncMock(side_effect=failure)
    service.db.rollback = AsyncMock()
    cleanup = MagicMock()

    @contextlib.asynccontextmanager
    async def context():
        assert service.db.rollback.await_count == 1
        yield cleanup

    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.get_db_context", context),
        pytest.raises(type(failure)),
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        repo.clear_fire_marker = AsyncMock()
        await service.fire(trigger.id, claimed_at=ticket)
    repo.clear_fire_marker.assert_awaited_once_with(
        cleanup, trigger_id=trigger.id, claimed_at=ticket
    )


@pytest.mark.security
def test_new_routines_default_to_the_creator_but_keep_per_tool_approval_independent():
    data = _interval()
    assert data.runs_as_creator is True
    assert data.action_mode is None
    assert data.model_copy(update={"action_mode": "per_tool"}).runs_as_creator is True


async def test_lease_renewal_error_propagates_after_independent_cleanup(monkeypatch):
    service = _service()
    trigger = _trigger()
    ticket = datetime.now(UTC)
    service.db.rollback = AsyncMock()
    cleanup = MagicMock()

    async def fail_renewal(*args):
        raise RuntimeError("Lease renewal failed")

    async def finish(*args, **kwargs):
        await asyncio.sleep(0)
        await asyncio.sleep(0)

    @contextlib.asynccontextmanager
    async def context():
        assert service.db.rollback.await_count == 1
        yield cleanup

    monkeypatch.setattr(service, "_keep_lease_alive", fail_renewal)
    monkeypatch.setattr(service, "_fire_loaded", finish)
    with (
        patch("app.services.agent_trigger.agent_trigger_repo") as repo,
        patch("app.services.agent_trigger.get_db_context", context),
        pytest.raises(RuntimeError, match="Lease renewal failed"),
    ):
        repo.get_by_id = AsyncMock(return_value=trigger)
        repo.clear_fire_marker = AsyncMock()
        await service.fire(trigger.id, claimed_at=ticket)
    repo.clear_fire_marker.assert_awaited_once_with(
        cleanup, trigger_id=trigger.id, claimed_at=ticket
    )


@pytest.mark.parametrize("caller", ["other", "background", "impersonated"])
async def test_only_owner_in_person_may_change_the_routine_action_mode(caller):
    trigger = _trigger(action_mode="per_tool")
    service = _service()
    service._owned = AsyncMock(return_value=trigger)
    ctx = _ctx()
    if caller == "other":
        ctx = replace(ctx, user_id=uuid.uuid4())
    if caller == "background":
        ctx = replace(ctx, routine_id=uuid.uuid4())
    with (
        patch(
            "app.services.agent_trigger.current_impersonator",
            return_value=uuid.uuid4() if caller == "impersonated" else None,
        ),
        pytest.raises(AuthorizationError, match=r"creator.*approval policy"),
    ):
        await service.update(ctx, trigger.agent_id, trigger.id, TriggerUpdate(action_mode="agent"))


async def test_delivery_does_not_apply_a_result_mode_changed_after_admission():
    trigger = _trigger(result_mode="report", answer_to="primary")
    with (
        patch(
            "app.services.agent_trigger.agent_trigger_repo.get_by_id",
            new=AsyncMock(return_value=trigger),
        ),
        patch(
            "app.services.agent_trigger.conversation_repo.create_message", new=AsyncMock()
        ) as post,
    ):
        delivered = await _service()._deliver(
            trigger,
            agent=_agent(),
            run=MagicMock(routine_policy={"result_mode": "inbox"}),
            answer="Done",
        )
    assert delivered.status == "unavailable"
    post.assert_not_awaited()


@pytest.mark.parametrize("mode, expected", [("per_run", "delivered"), ("shared", "run_log")])
async def test_chat_modes_retain_the_execution_transcript_without_copying_its_answer(
    mode: str, expected: str
) -> None:
    conversation_id = uuid.uuid4()
    with patch(
        "app.services.agent_trigger.conversation_repo.create_message", new=AsyncMock()
    ) as copy:
        delivery = await _service()._deliver(
            _trigger(),
            agent=_agent(),
            run=MagicMock(routine_policy={"chat_mode": mode}, conversation_id=conversation_id),
            answer="Completed report",
        )
    assert delivery.status == expected and delivery.conversation_id == conversation_id
    copy.assert_not_awaited()


def test_a_chat_mode_update_cannot_clear_its_value() -> None:
    with pytest.raises(PydanticValidationError, match="chat_mode cannot be set to null"):
        TriggerUpdate.model_validate({"chat_mode": None})
