"""Synthetic dispatcher coverage for the deterministic research review gate."""

import json
import uuid
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Literal, Self
from unittest.mock import AsyncMock

import pytest

from app.core.permissions import AuthContext
from app.db.models.workflow_run import NodeRunStatus
from app.services.workflow_execution import context, dispatcher
from app.workflows import _registry
from app.workflows.contracts.results import Completed
from app.workflows.graph.model import WorkflowGraph
from app.workflows.nodes.betty_research_review_gate._handler import (
    ResearchReviewGateConfig,
    ResearchReviewGateInput,
)

pytestmark = pytest.mark.anyio
V7 = Path(__file__).resolve().parents[3] / "workflows" / "betty-research" / "v7"


def _finding(row_id: str, **overrides: str) -> dict[str, str]:
    return {
        "row_id": row_id,
        "status": "verified",
        "check_status": "verified",
        "privacy_status": "pass",
        "figure_status": "value",
        **overrides,
    }


def _begun(
    node_input: ResearchReviewGateInput,
    *,
    reviewer: Literal["cross_checker", "privacy_reviewer"] = "cross_checker",
) -> dispatcher.BegunAttempt:
    _registry.load_builtins()
    definition = _registry.get("betty.research.review_gate", 1)
    node_id = uuid.uuid4()
    organization_id = uuid.uuid4()
    run_id = uuid.uuid4()
    node_run_id = uuid.uuid4()
    return dispatcher.BegunAttempt(
        workflow_run_id=run_id,
        node_run_id=node_run_id,
        node_instance_id=node_id,
        organization_id=organization_id,
        attempt_id=uuid.uuid4(),
        attempt_no=1,
        handler_config=ResearchReviewGateConfig(reviewer=reviewer),
        handler_input=node_input,
        definition=definition,
        handler=definition.handler,
        dispatch_context=context.DispatchContext(
            organization_id=organization_id,
            workflow_run_id=run_id,
            node_run_id=node_run_id,
            node_instance_id=node_id,
            attempt_no=1,
            auth=AuthContext(user_id=uuid.uuid4(), organization_id=organization_id, role="owner"),
            resumed_agent_run_id=None,
        ),
        timeout_seconds=5,
        retry_guarantee=definition.retry_guarantee,
        dispatch_token=uuid.uuid4(),
    )


async def test_exact_complete_review_is_approved_through_dispatcher() -> None:
    ids = ["a" * 32, "b" * 32]
    outcome = await dispatcher.call_handler(
        _begun(
            ResearchReviewGateInput(
                findings=[_finding(row_id) for row_id in ids],
                reviewed_finding_ids=ids,
                approved=True,
            )
        )
    )

    assert isinstance(outcome.result, Completed)
    assert outcome.result.output.approved is True
    assert outcome.result.output.reason == "approved"
    assert outcome.cost == Decimal(0)
    with pytest.raises(RuntimeError):
        context.current()


@pytest.mark.parametrize(
    ("findings", "reviewed", "approved", "reason"),
    [
        ([_finding("a" * 32), _finding("b" * 32)], ["a" * 32], True, "review_incomplete"),
        ([_finding("a" * 32), _finding("a" * 32)], ["a" * 32], True, "review_incomplete"),
        ([_finding("a" * 32)], ["a" * 32, "a" * 32], True, "review_incomplete"),
        ([_finding("a" * 32)], ["a" * 32], False, "review_declined"),
        ([], [], True, "no_publishable_findings"),
    ],
)
async def test_incomplete_declined_or_empty_review_never_passes(
    findings: list[dict[str, str]], reviewed: list[str], approved: bool, reason: str
) -> None:
    outcome = await dispatcher.call_handler(
        _begun(
            ResearchReviewGateInput(
                findings=findings,
                reviewed_finding_ids=reviewed,
                approved=approved,
            )
        )
    )

    assert isinstance(outcome.result, Completed)
    assert outcome.result.output.approved is False
    assert outcome.result.output.reason == reason


async def test_nonpublishable_rows_do_not_enter_the_review_set() -> None:
    rows = [_finding("a" * 32), _finding("b" * 32, status="disputed")]
    outcome = await dispatcher.call_handler(
        _begun(
            ResearchReviewGateInput(
                findings=rows,
                reviewed_finding_ids=["a" * 32],
                approved=True,
            )
        )
    )

    assert isinstance(outcome.result, Completed)
    assert outcome.result.output.approved is True


async def test_checker_rejection_skips_privacy_even_if_it_would_approve_and_blocks_writes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The dispatcher OR-joins live wires; a publisher edge must not bypass rejection."""
    _registry.load_builtins()
    workflow = json.loads((V7 / "brief-writer.v7.workflow.json").read_text(encoding="utf-8"))
    graph = WorkflowGraph.model_validate(workflow["graph"])
    by_label = {node.label: node for node in graph.nodes}
    checker_if = by_label["Cross Checker approved?"]
    privacy_agent = by_label["Review privacy of current findings"]
    privacy_gate = by_label["Require complete privacy reviewer review"]
    brief_publisher = by_label["Recompute and guard brief"]
    brief_rows = by_label["For each guarded row"]
    findings_publisher = next(
        node
        for node in graph.nodes
        if node.definition_id == "betty.research.publish" and node.config.get("mode") == "findings"
    )
    writes = {
        node.id
        for node in graph.nodes
        if node.definition_id in {"table.record.upsert", "notification.send"}
    }

    # This is a valid hypothetical privacy decision. The dispatcher must still
    # skip that agent when the cross-checker's exclusive branch is false.
    finding_id = "a" * 32
    privacy_outcome = await dispatcher.call_handler(
        _begun(
            ResearchReviewGateInput(
                findings=[_finding(finding_id)],
                reviewed_finding_ids=[finding_id],
                approved=True,
            ),
            reviewer="privacy_reviewer",
        )
    )
    assert isinstance(privacy_outcome.result, Completed)
    assert privacy_outcome.result.output.approved is True

    run_id = uuid.uuid4()
    checker_run = SimpleNamespace(
        id=uuid.uuid4(),
        node_instance_id=checker_if.id,
        status=NodeRunStatus.SUCCEEDED.value,
        scope_path=[],
    )
    # The findings publisher has already completed when the checker branches.
    # If its old direct edge to privacy returns, this live result would OR-join
    # with the checker's dead `true` wire and schedule privacy.
    findings_run = SimpleNamespace(
        id=uuid.uuid4(),
        node_instance_id=findings_publisher.id,
        status=NodeRunStatus.SUCCEEDED.value,
        scope_path=[],
    )
    predecessors = {
        checker_if.id: checker_run,
        findings_publisher.id: findings_run,
    }
    attempts = {
        checker_run.id: SimpleNamespace(result={"output": {"branch": "false"}}),
        findings_run.id: SimpleNamespace(result={"output": {"findings": [_finding(finding_id)]}}),
    }
    created: dict[uuid.UUID, SimpleNamespace] = {}
    queued: list[uuid.UUID] = []

    async def get_node_run(
        _db: object,
        *,
        workflow_run_id: uuid.UUID,
        node_instance_id: uuid.UUID,
        scope_path: list[dict[str, object]],
    ) -> SimpleNamespace | None:
        assert workflow_run_id == run_id
        assert scope_path == []
        return predecessors.get(node_instance_id)

    async def get_latest_attempt(_db: object, *, node_run_id: uuid.UUID) -> SimpleNamespace | None:
        return attempts.get(node_run_id)

    async def create_node_run(
        _db: object,
        *,
        organization_id: uuid.UUID,
        workflow_run_id: uuid.UUID,
        node_instance_id: uuid.UUID,
        scope_path: list[dict[str, object]],
        skipped_at: object | None,
    ) -> SimpleNamespace:
        assert organization_id == run.organization_id
        assert workflow_run_id == run_id
        node_run = SimpleNamespace(
            id=uuid.uuid4(),
            node_instance_id=node_instance_id,
            status=(
                NodeRunStatus.SKIPPED.value
                if skipped_at is not None
                else NodeRunStatus.PENDING.value
            ),
            scope_path=scope_path,
        )
        created[node_instance_id] = node_run
        return node_run

    async def queue_dispatch(_db: object, *, run: SimpleNamespace, node_run_id: uuid.UUID) -> None:
        assert run.id == run_id
        queued.append(node_run_id)

    class _Savepoint:
        async def __aenter__(self) -> Self:
            return self

        async def __aexit__(self, *_exc_info: object) -> bool:
            return False

    monkeypatch.setattr(dispatcher.workflow_run_repo, "get_node_run_by_identity", get_node_run)
    monkeypatch.setattr(dispatcher.workflow_run_repo, "get_latest_attempt", get_latest_attempt)
    monkeypatch.setattr(dispatcher.workflow_run_repo, "create_node_run", create_node_run)
    monkeypatch.setattr(
        dispatcher.workflow_run_repo, "has_live_outbox", AsyncMock(return_value=True)
    )
    monkeypatch.setattr(
        dispatcher.dispatch_queue,
        "queue_dispatch",
        AsyncMock(side_effect=queue_dispatch),
    )
    monkeypatch.setattr(dispatcher.events, "append", AsyncMock())
    db = SimpleNamespace(begin_nested=lambda: _Savepoint(), scalar=AsyncMock(return_value=0))
    run = SimpleNamespace(id=run_id, organization_id=uuid.uuid4())

    await dispatcher._advance(
        db,
        run=run,
        completed_node_instance_id=checker_if.id,
        scope_path=[],
        graph=graph,
    )

    assert created[privacy_agent.id].status == NodeRunStatus.SKIPPED.value
    assert created[privacy_gate.id].status == NodeRunStatus.SKIPPED.value
    assert created[brief_publisher.id].status == NodeRunStatus.SKIPPED.value
    assert created[brief_rows.id].status == NodeRunStatus.SKIPPED.value
    assert writes.isdisjoint(created)
    queued_instances = {
        node_instance_id for node_instance_id, node_run in created.items() if node_run.id in queued
    }
    assert writes.isdisjoint(queued_instances)
    assert privacy_agent.id not in queued_instances
