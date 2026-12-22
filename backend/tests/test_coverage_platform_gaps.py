"""Targeted tests for platform lines the full suite otherwise misses."""

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.exceptions import NotFoundError
from app.services.embedding_resolution import bedrock_environment_credentials_allowed
from app.services.pre_confirmation import PreConfirmationService
from app.services.virtual_tables.records import RecordQuery
from app.services.virtual_tables.triggers import TableTriggerService
from app.workflows import _registry


def test_bedrock_environment_credentials_need_the_configured_org(monkeypatch):
    org = uuid.uuid4()
    monkeypatch.setenv("BETTY_BEDROCK_ORGANIZATION_ID", "not-a-uuid")
    assert bedrock_environment_credentials_allowed(org) is False
    monkeypatch.setenv("BETTY_BEDROCK_ORGANIZATION_ID", str(uuid.uuid4()))
    assert bedrock_environment_credentials_allowed(org) is False
    monkeypatch.setenv("BETTY_BEDROCK_ORGANIZATION_ID", str(org))
    assert bedrock_environment_credentials_allowed(org) is True
    assert bedrock_environment_credentials_allowed(None) is False


@pytest.mark.anyio
async def test_resume_table_trigger_paths():
    service = PreConfirmationService(MagicMock())
    ctx = MagicMock()
    table_id, trigger_id = uuid.uuid4(), uuid.uuid4()
    cutoff = datetime.now(UTC)
    with patch("app.services.pre_confirmation.TableTriggerService") as trigger_service:
        instance = trigger_service.return_value
        instance.set_active = AsyncMock()
        instance.resume_after_preconfirmation = AsyncMock()
        await service._resume_table_trigger(
            None, ctx, table_id=table_id, trigger_id=trigger_id, cutoff=None
        )
        instance.set_active.assert_awaited_once()
        await service._resume_table_trigger(
            None, ctx, table_id=table_id, trigger_id=trigger_id, cutoff=cutoff
        )
        instance.resume_after_preconfirmation.assert_awaited_once()

        tenant_db = MagicMock()
        sessions = MagicMock()
        sessions.begin.return_value.__aenter__ = AsyncMock(return_value=tenant_db)
        sessions.begin.return_value.__aexit__ = AsyncMock(return_value=False)
        with patch("app.services.pre_confirmation.bind_table_access", new=AsyncMock()):
            await service._resume_table_trigger(
                sessions, ctx, table_id=table_id, trigger_id=trigger_id, cutoff=None
            )
            await service._resume_table_trigger(
                sessions, ctx, table_id=table_id, trigger_id=trigger_id, cutoff=cutoff
            )
        assert instance.set_active.await_count == 2
        assert instance.resume_after_preconfirmation.await_count == 2


@pytest.mark.anyio
async def test_table_triggers_skips_orgs_without_a_context():
    service = PreConfirmationService(MagicMock())
    user_id = uuid.uuid4()
    orgs = [(SimpleNamespace(id=uuid.uuid4()), None)]
    with (
        patch(
            "app.services.pre_confirmation.organization_repo.list_for_user",
            new=AsyncMock(return_value=orgs),
        ),
        patch(
            "app.services.pre_confirmation.table_rls_state",
            new=AsyncMock(return_value=SimpleNamespace(active=False)),
        ),
        patch("app.services.pre_confirmation.PrincipalService") as principal,
    ):
        principal.return_value.for_member = AsyncMock(return_value=None)
        assert await service._table_triggers(user_id, datetime.now(UTC)) == []


@pytest.mark.anyio
async def test_resume_after_preconfirmation_refuses_a_stale_cutoff():
    service = TableTriggerService(MagicMock())
    ctx = MagicMock()
    ctx.subject_id = uuid.uuid4()
    cutoff = datetime.now(UTC)
    with (
        patch("app.services.virtual_tables.triggers.require_human_publisher"),
        patch(
            "app.services.virtual_tables.triggers.user_repo.get_by_id_for_update",
            new=AsyncMock(return_value=None),
        ),
        pytest.raises(NotFoundError),
    ):
        await service.resume_after_preconfirmation(ctx, uuid.uuid4(), uuid.uuid4(), cutoff)


def test_betty_node_sync_removes_disabled_definitions(monkeypatch):
    definition = SimpleNamespace(id="bee.intake", version=1)
    monkeypatch.setitem(_registry._betty_definitions, "bee.intake", {1: definition})
    monkeypatch.setitem(_registry.REGISTRY, "bee.intake", {1: definition})
    monkeypatch.delenv("BETTY_BEE_WORKFLOWS_ENABLED", raising=False)
    monkeypatch.delenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", raising=False)
    _registry._sync_betty_nodes()
    assert "bee.intake" not in _registry.REGISTRY
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    _registry._sync_betty_nodes()
    assert _registry.REGISTRY["bee.intake"][1] is definition
    monkeypatch.delenv("BETTY_BEE_WORKFLOWS_ENABLED")
    _registry._sync_betty_nodes()
    assert "bee.intake" not in _registry.REGISTRY


@pytest.mark.anyio
async def test_estimate_connection_change_for_non_embedding():
    from app.services.embedding_probe import EmbeddingProbeService

    service = EmbeddingProbeService(MagicMock(), MagicMock())
    service.connections._editable = AsyncMock(return_value=SimpleNamespace(kind="document_parser"))
    estimate = await service.estimate_connection_change(MagicMock(), uuid.uuid4())
    assert estimate.calls == 0
    assert estimate.knowledge_bases == 0


@pytest.mark.anyio
async def test_list_records_refuses_cursor_with_offset():
    from app.services.virtual_tables.records import InvalidQueryError, RecordOperations

    service = RecordOperations(MagicMock())
    with pytest.raises(InvalidQueryError):
        await service.list_records(
            MagicMock(),
            uuid.uuid4(),
            RecordQuery(skip=1),
            after_cursor=(datetime.now(UTC), uuid.uuid4()),
        )


@pytest.mark.anyio
async def test_table_triggers_entries_and_resume_actions():
    service = PreConfirmationService(MagicMock())
    user_id = uuid.uuid4()
    before = datetime.now(UTC)
    org = SimpleNamespace(id=uuid.uuid4())
    ctx = MagicMock()
    workflow = SimpleNamespace(id=uuid.uuid4(), name="Flow")
    fenced = SimpleNamespace(
        id=uuid.uuid4(),
        table_id=uuid.uuid4(),
        created_at=before,
        activated_at=None,
        is_active=True,
        organization_id=org.id,
    )
    # created_at == cutoff is not fenced; make it earlier for the fenced case
    from datetime import timedelta

    fenced.created_at = before - timedelta(days=1)
    paused = SimpleNamespace(
        id=uuid.uuid4(),
        table_id=uuid.uuid4(),
        created_at=before,
        activated_at=None,
        is_active=False,
        organization_id=org.id,
    )
    service._reaches = AsyncMock(return_value=True)
    service._resume_table_trigger = AsyncMock()
    with (
        patch(
            "app.services.pre_confirmation.organization_repo.list_for_user",
            new=AsyncMock(return_value=[(org, None)]),
        ),
        patch(
            "app.services.pre_confirmation.table_rls_state",
            new=AsyncMock(return_value=SimpleNamespace(active=True)),
        ),
        patch("app.services.pre_confirmation.PrincipalService") as principal,
        patch("app.services.pre_confirmation.bind_table_access", new=AsyncMock()),
        patch(
            "app.services.pre_confirmation.organization_repo.get_by_id",
            new=AsyncMock(return_value=SimpleNamespace(name="Org")),
        ),
        patch(
            "app.services.pre_confirmation.pre_confirmation_repo.table_triggers",
            new=AsyncMock(return_value=[(fenced, workflow), (paused, workflow)]),
        ),
    ):
        principal.return_value.for_member = AsyncMock(return_value=ctx)
        entries = await service._table_triggers(user_id, before)
    assert len(entries) == 2
    for entry in entries:
        await entry.acts["resume"]()
    assert service._resume_table_trigger.await_count == 2


@pytest.mark.anyio
async def test_set_active_review_cutoff_mismatch_refused():
    from app.schemas.virtual_table_trigger import TableTriggerUpdate

    service = TableTriggerService(MagicMock())
    service.db.refresh = AsyncMock()
    table = SimpleNamespace(id=uuid.uuid4())
    trigger = SimpleNamespace(
        execution_principal_user_id=uuid.uuid4(),
        created_at=datetime.now(UTC),
        activated_at=None,
    )
    service._load_table = AsyncMock(return_value=table)
    service._ensure_live = MagicMock()
    service._trigger = AsyncMock(return_value=trigger)
    ctx = MagicMock()
    ctx.subject_id = uuid.uuid4()
    with pytest.raises(NotFoundError):
        await service._set_active(
            ctx,
            table.id,
            uuid.uuid4(),
            TableTriggerUpdate(is_active=False),
            review_cutoff=datetime.now(UTC),
        )


@pytest.mark.anyio
async def test_fire_context_fresh_user_gone_or_inactive():
    from app.services.virtual_tables.triggers import TableTriggerConsumer

    service = TableTriggerConsumer(MagicMock())
    principal_id = uuid.uuid4()
    trigger = SimpleNamespace(
        execution_principal_user_id=principal_id, organization_id=uuid.uuid4()
    )
    user = SimpleNamespace(id=principal_id, is_active=True)
    with (
        patch(
            "app.services.virtual_tables.triggers.member_repo.get_active",
            new=AsyncMock(return_value=SimpleNamespace()),
        ),
        patch(
            "app.services.virtual_tables.triggers.user_repo.get_by_id",
            new=AsyncMock(return_value=None),
        ),
    ):
        assert await service._fire_context(trigger, MagicMock(), user) is None
    with (
        patch(
            "app.services.virtual_tables.triggers.member_repo.get_active",
            new=AsyncMock(return_value=SimpleNamespace()),
        ),
        patch(
            "app.services.virtual_tables.triggers.user_repo.get_by_id",
            new=AsyncMock(return_value=SimpleNamespace(id=principal_id, is_active=False)),
        ),
    ):
        assert await service._fire_context(trigger, MagicMock(), user) is None


@pytest.mark.anyio
async def test_attachment_reader_non_vision_connection_formats():
    from app.services.attachment_reading import AttachmentReader, AttachmentReadingService

    service = AttachmentReadingService(MagicMock())
    reader = AttachmentReader(kind="connection", connection_id=uuid.uuid4())
    chat_file = SimpleNamespace(filename="notes.pdf", mime_type="application/pdf")
    with patch(
        "app.services.attachment_reading.service_connection_repo.get_visible",
        new=AsyncMock(return_value=SimpleNamespace(kind="document_parser", provider="pymupdf")),
    ):
        result = await service.for_file(chat_file, reader, uuid.uuid4())
    assert result is reader or result.kind == "builtin"


def test_mcp_app_http_client_without_endpoint():
    from app.agents.mcp_apps import _app_http_client

    client = _app_http_client()
    assert client is not None


@pytest.mark.anyio
async def test_table_triggers_scoped_sessions_skip_missing_context():
    service = PreConfirmationService(MagicMock())
    service.db.bind = MagicMock()
    orgs = [(SimpleNamespace(id=uuid.uuid4()), None), (SimpleNamespace(id=uuid.uuid4()), None)]
    tenant_db = MagicMock()
    sessions = MagicMock()
    sessions.begin.return_value.__aenter__ = AsyncMock(return_value=tenant_db)
    sessions.begin.return_value.__aexit__ = AsyncMock(return_value=False)
    with (
        patch(
            "app.services.pre_confirmation.organization_repo.list_for_user",
            new=AsyncMock(return_value=orgs),
        ),
        patch(
            "app.services.pre_confirmation.table_rls_state",
            new=AsyncMock(return_value=SimpleNamespace(active=True)),
        ),
        patch(
            "app.services.pre_confirmation.async_sessionmaker",
            return_value=sessions,
        ),
        patch("app.services.pre_confirmation.PrincipalService") as principal,
    ):
        principal.return_value.for_member = AsyncMock(return_value=None)
        assert await service._table_triggers(uuid.uuid4(), datetime.now(UTC)) == []


@pytest.mark.anyio
async def test_decide_blocks_fenced_trigger():
    from app.services.virtual_tables.triggers import TableTriggerConsumer

    service = TableTriggerConsumer(MagicMock())
    principal_id = uuid.uuid4()
    cutoff = datetime.now(UTC)
    trigger = SimpleNamespace(
        id=uuid.uuid4(),
        revision=1,
        execution_principal_user_id=principal_id,
        is_fenced_for_preconfirmation=lambda uid, cut: True,
    )
    event = SimpleNamespace(id=uuid.uuid4(), organization_id=uuid.uuid4())
    with patch(
        "app.services.virtual_tables.triggers.trigger_repo.add_admission",
        new=AsyncMock(),
    ) as add:
        result = await service._decide(
            trigger,
            event,
            None,
            None,
            principal_user=SimpleNamespace(pre_confirmation_cutoff=cutoff),
            locked_principal_user_id=principal_id,
        )
    assert result is None
    add.assert_awaited_once()


@pytest.mark.anyio
async def test_decide_blocks_principal_mismatch():
    from app.services.virtual_tables.triggers import TableTriggerConsumer

    service = TableTriggerConsumer(MagicMock())
    trigger = SimpleNamespace(id=uuid.uuid4(), revision=1, execution_principal_user_id=uuid.uuid4())
    event = SimpleNamespace(id=uuid.uuid4(), organization_id=uuid.uuid4())
    with patch(
        "app.services.virtual_tables.triggers.trigger_repo.add_admission",
        new=AsyncMock(),
    ):
        assert (
            await service._decide(
                trigger,
                event,
                None,
                None,
                principal_user=None,
                locked_principal_user_id=uuid.uuid4(),
            )
            is None
        )


@pytest.mark.anyio
async def test_fire_context_without_member_context():
    from app.services.virtual_tables.triggers import TableTriggerConsumer

    service = TableTriggerConsumer(MagicMock())
    principal_id = uuid.uuid4()
    trigger = SimpleNamespace(
        execution_principal_user_id=principal_id, organization_id=uuid.uuid4()
    )
    user = SimpleNamespace(id=principal_id, is_active=True)
    with (
        patch(
            "app.services.virtual_tables.triggers.member_repo.get_active",
            new=AsyncMock(return_value=SimpleNamespace()),
        ),
        patch(
            "app.services.virtual_tables.triggers.user_repo.get_by_id",
            new=AsyncMock(return_value=user),
        ),
        patch("app.services.virtual_tables.triggers.PrincipalService") as principal,
    ):
        principal.return_value.for_deferred_member = AsyncMock(return_value=None)
        assert await service._fire_context(trigger, MagicMock(), user) is None


def test_betty_node_sync_keeps_other_versions(monkeypatch):
    mine = SimpleNamespace(id="bee.intake", version=1)
    other = SimpleNamespace(id="bee.intake", version=1)
    extra = SimpleNamespace(id="bee.promote", version=1)
    monkeypatch.setitem(_registry._betty_definitions, "bee.intake", {1: mine})
    monkeypatch.setitem(_registry._betty_definitions, "bee.promote", {1: extra})
    monkeypatch.setitem(_registry.REGISTRY, "bee.intake", {1: other})
    monkeypatch.setitem(_registry.REGISTRY, "bee.promote", {1: extra})
    monkeypatch.delenv("BETTY_BEE_WORKFLOWS_ENABLED", raising=False)
    monkeypatch.delenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", raising=False)
    _registry._sync_betty_nodes()
    assert _registry.REGISTRY["bee.intake"][1] is other
    assert "bee.promote" not in _registry.REGISTRY


@pytest.mark.anyio
async def test_table_triggers_skips_unreachable_workflow():
    service = PreConfirmationService(MagicMock())
    org = SimpleNamespace(id=uuid.uuid4())
    trigger = SimpleNamespace(
        id=uuid.uuid4(),
        table_id=uuid.uuid4(),
        created_at=datetime.now(UTC),
        activated_at=None,
        is_active=True,
        organization_id=org.id,
    )
    workflow = SimpleNamespace(id=uuid.uuid4(), name="Flow")
    service._reaches = AsyncMock(return_value=False)
    with (
        patch(
            "app.services.pre_confirmation.organization_repo.list_for_user",
            new=AsyncMock(return_value=[(org, None)]),
        ),
        patch(
            "app.services.pre_confirmation.table_rls_state",
            new=AsyncMock(return_value=SimpleNamespace(active=False)),
        ),
        patch("app.services.pre_confirmation.PrincipalService") as principal,
        patch(
            "app.services.pre_confirmation.pre_confirmation_repo.table_triggers",
            new=AsyncMock(return_value=[(trigger, workflow)]),
        ),
    ):
        principal.return_value.for_member = AsyncMock(return_value=MagicMock())
        assert await service._table_triggers(uuid.uuid4(), datetime.now(UTC)) == []


@pytest.mark.anyio
async def test_estimate_connection_change_checks_key():
    from app.services.embedding_probe import EmbeddingProbeEstimate, EmbeddingProbeService

    service = EmbeddingProbeService(MagicMock(), MagicMock())
    row = SimpleNamespace(
        kind="embedding",
        secret_id=uuid.uuid4(),
        organization_id=uuid.uuid4(),
        provider="openai",
        base_url=None,
        id=uuid.uuid4(),
    )
    service.connections._editable = AsyncMock(return_value=row)
    service.connections._check_key = AsyncMock()
    service._estimate = AsyncMock(
        return_value=EmbeddingProbeEstimate(calls=0, max_calls=0, knowledge_bases=0)
    )
    with (
        patch(
            "app.services.embedding_probe.knowledge_base_repo.list_by_endpoint",
            new=AsyncMock(return_value=[]),
        ),
        patch(
            "app.services.embedding_probe._authorize_connection_sources",
            new=AsyncMock(),
        ),
    ):
        estimate = await service.estimate_connection_change(MagicMock(), row.id)
    assert estimate.calls == 0
    service.connections._check_key.assert_awaited_once()
