"""Real entrypoints refuse BEE runs outside the pinned org and non-API/schedule triggers (#245).

Start-time refusals go through `WorkflowExecutionService.start` before anything is
admitted; execution refusals go through `dispatcher.call_handler`, so the handler is
never awaited. Only the pure gate and the service's own methods are replaced.
"""

import inspect
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import AuthorizationError
from app.db.models.workflow_run import WorkflowRunMode, WorkflowRunTrigger
from app.schemas.workflow_run import WorkflowRunStart
from app.services.workflow_execution import dispatcher, facade
from app.services.workflow_execution.bee_gate import (
    BEE_FLAG,
    BEE_ORG_ENV,
    REFUSED_FLAG_OFF,
    REFUSED_MODE,
    REFUSED_ORGANIZATION,
    REFUSED_TRIGGER,
)
from app.services.workflow_execution.facade import WorkflowExecutionService
from app.workflows.contracts.results import Failed

PINNED = uuid.UUID("00000000-0000-0000-0000-00000000bee1")
OTHER = uuid.UUID("00000000-0000-0000-0000-00000000bee2")


@pytest.fixture(autouse=True)
def _bee_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(BEE_FLAG, "1")
    monkeypatch.setenv(BEE_ORG_ENV, str(PINNED))


def _graph_with_bee_node() -> SimpleNamespace:
    node = SimpleNamespace(id=uuid.uuid4(), definition_id="bee.intake")
    return SimpleNamespace(nodes=(node,), entry_node_id=node.id)


def _start_service(*, workflow_org: uuid.UUID) -> tuple[WorkflowExecutionService, AsyncMock]:
    service = WorkflowExecutionService(MagicMock())
    workflow = SimpleNamespace(id=uuid.uuid4(), status="published", organization_id=workflow_org)
    service._authorize = AsyncMock(return_value=workflow)  # type: ignore[method-assign]
    service._resolve_start_graph = AsyncMock(  # type: ignore[method-assign]
        return_value=(_graph_with_bee_node(), uuid.uuid4(), None, None)
    )
    admit = AsyncMock()
    service._admit = admit  # type: ignore[method-assign]
    return service, admit


async def _start(
    service: WorkflowExecutionService,
    *,
    triggered_by: WorkflowRunTrigger,
    mode: WorkflowRunMode = WorkflowRunMode.REAL,
) -> None:
    await service.start(
        MagicMock(),
        uuid.uuid4(),
        mode=mode,
        triggered_by=triggered_by,
    )


@pytest.mark.anyio
async def test_api_start_of_bee_workflow_in_other_org_is_refused_before_admission() -> None:
    service, admit = _start_service(workflow_org=OTHER)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.API)
    assert caught.value.details["code"] == REFUSED_ORGANIZATION
    admit.assert_not_awaited()


@pytest.mark.anyio
async def test_scheduled_start_of_bee_workflow_in_other_org_is_refused() -> None:
    service, admit = _start_service(workflow_org=OTHER)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.SCHEDULE)
    assert caught.value.details["code"] == REFUSED_ORGANIZATION
    admit.assert_not_awaited()


@pytest.mark.anyio
async def test_table_created_start_of_bee_workflow_is_refused_before_admission() -> None:
    service, admit = _start_service(workflow_org=PINNED)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.TABLE_CREATED)
    assert caught.value.details["code"] == REFUSED_TRIGGER
    admit.assert_not_awaited()


@pytest.mark.anyio
async def test_flag_off_start_of_bee_workflow_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(BEE_FLAG, "0")
    service, admit = _start_service(workflow_org=PINNED)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.API)
    assert caught.value.details["code"] == REFUSED_FLAG_OFF
    admit.assert_not_awaited()


@pytest.mark.anyio
async def test_test_mode_start_of_bee_workflow_is_refused_before_admission(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(facade, "resolve_access", AsyncMock(return_value=True))
    service, admit = _start_service(workflow_org=PINNED)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.API, mode=WorkflowRunMode.TEST)
    assert caught.value.details["code"] == REFUSED_MODE
    admit.assert_not_awaited()


@pytest.mark.anyio
async def test_missing_organization_pin_start_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(BEE_ORG_ENV)
    service, admit = _start_service(workflow_org=PINNED)
    with pytest.raises(AuthorizationError) as caught:
        await _start(service, triggered_by=WorkflowRunTrigger.API)
    assert caught.value.details["code"] == REFUSED_ORGANIZATION
    admit.assert_not_awaited()


def test_start_origin_is_server_derived_not_client_supplied() -> None:
    """The POST body has no origin field, and the service defaults the origin to API."""
    assert "triggered_by" not in WorkflowRunStart.model_fields
    default = inspect.signature(WorkflowExecutionService.start).parameters["triggered_by"].default
    assert default is WorkflowRunTrigger.API


def _attempt(*, node_id: str, triggered_by: str, mode: str, org: uuid.UUID, handler: AsyncMock):
    """A real `BegunAttempt`, with the gate's decision made the way the facade makes it."""
    from app.services.workflow_execution import bee_gate

    definition = SimpleNamespace(id=node_id, handler=handler, retry_guarantee=None)
    node = SimpleNamespace(id=uuid.uuid4())
    run_id = uuid.uuid4()
    node_run_id = uuid.uuid4()
    return dispatcher.BegunAttempt(
        workflow_run_id=run_id,
        node_run_id=node_run_id,
        node_instance_id=node.id,
        organization_id=org,
        attempt_id=uuid.uuid4(),
        attempt_no=1,
        handler_config=None,
        handler_input=None,
        definition=definition,
        handler=handler,
        dispatch_context=dispatcher.context.DispatchContext(
            organization_id=org,
            workflow_run_id=run_id,
            node_run_id=node_run_id,
            node_instance_id=node.id,
            attempt_no=1,
            auth=MagicMock(),
            resumed_agent_run_id=None,
        ),
        timeout_seconds=None,
        retry_guarantee=None,
        dispatch_token=uuid.uuid4(),
        refusal=bee_gate.bee_refusal(
            node_id, run_organization_id=org, triggered_by=triggered_by, mode=mode
        ),
    )


@pytest.mark.anyio
async def test_scheduled_bee_attempt_in_pinned_org_runs_its_handler() -> None:
    handler = AsyncMock(return_value="handled")
    begun = _attempt(
        node_id="bee.intake", triggered_by="schedule", mode="real", org=PINNED, handler=handler
    )
    outcome = await dispatcher.call_handler(begun)
    handler.assert_awaited_once()
    assert outcome.result == "handled"


@pytest.mark.anyio
async def test_table_trigger_bee_attempt_never_reaches_its_handler() -> None:
    handler = AsyncMock()
    begun = _attempt(
        node_id="bee.intake", triggered_by="table_created", mode="real", org=PINNED, handler=handler
    )
    outcome = await dispatcher.call_handler(begun)
    handler.assert_not_awaited()
    assert isinstance(outcome.result, Failed)
    assert outcome.result.error.code == REFUSED_TRIGGER


@pytest.mark.anyio
async def test_other_org_attempt_never_reaches_its_handler() -> None:
    handler = AsyncMock()
    begun = _attempt(
        node_id="bee.intake", triggered_by="api", mode="real", org=OTHER, handler=handler
    )
    outcome = await dispatcher.call_handler(begun)
    handler.assert_not_awaited()
    assert outcome.result.error.code == REFUSED_ORGANIZATION


@pytest.mark.anyio
async def test_approved_manual_pinned_org_attempt_runs_its_handler() -> None:
    handler = AsyncMock(return_value="handled")
    begun = _attempt(
        node_id="bee.intake", triggered_by="api", mode="real", org=PINNED, handler=handler
    )
    outcome = await dispatcher.call_handler(begun)
    handler.assert_awaited_once()
    assert outcome.result == "handled"
