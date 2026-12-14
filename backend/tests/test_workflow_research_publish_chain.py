"""The research chain's publication tail: review gate, publish, writes, notification.

Synthetic only. Pinned here: the published graph (export and installer form) carries
betty.research.publish and betty.research.review_gate after the staged brief; every
table write and the notification sit downstream of the reviewer's approval and the
gate, so a rejection, an expiry, a refused brief or a gate hold cannot publish; the
gate approves only the exact verified, privacy-passing set and holds a
privacy-blocked or small-count batch; and the whole graph passes the publish
validator with synthetic resources.
"""

import asyncio
import hashlib
import json
import uuid

import pytest

from app.core.permissions import AuthContext, OrgRoleName
from app.services import betty_research_publish as publication
from app.workflows import research_pipeline
from app.workflows.graph import validate as graph_validation
from app.workflows.graph.model import WorkflowGraph
from app.workflows.nodes.betty_research_review_gate._handler import (
    ResearchReviewGateConfig,
    ResearchReviewGateInput,
)
from app.workflows.nodes.betty_research_review_gate._handler import (
    handle as gate_handle,
)
from app.workflows.nodes.data_map._handler import DataMapConfig, DataMapInput
from app.workflows.nodes.data_map._handler import handle as map_handle

REVIEWER = uuid.UUID(int=99)
TABLES = {
    name: (uuid.UUID(int=100 + index), 1)
    for index, name in enumerate(research_pipeline.RESEARCH_TABLES)
}
WRITES = {"table.record.upsert", "notification.send"}


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    monkeypatch.setenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", "1")


def _graph() -> WorkflowGraph:
    return research_pipeline.build_graph(
        analyst_profile_id=uuid.UUID(int=1),
        checker_profile_id=uuid.UUID(int=2),
        tables=TABLES,
        reviewer_user_id=REVIEWER,
    )


def _by_label(graph: WorkflowGraph) -> dict[str, object]:
    return {node.label: node for node in graph.nodes if node.label}


def _ancestors(graph: WorkflowGraph, node_id: uuid.UUID) -> set[uuid.UUID]:
    parents: dict[uuid.UUID, set[uuid.UUID]] = {}
    for edge in graph.edges:
        parents.setdefault(edge.target_node_id, set()).add(edge.source_node_id)
    for node in graph.nodes:
        if node.scope_id is not None:
            parents.setdefault(node.id, set()).add(node.scope_id)
    seen: set[uuid.UUID] = set()
    stack = list(parents.get(node_id, ()))
    while stack:
        current = stack.pop()
        if current not in seen:
            seen.add(current)
            stack.extend(parents.get(current, ()))
    return seen


def _incoming(graph: WorkflowGraph, node_id: uuid.UUID) -> list[tuple[uuid.UUID, str]]:
    return [
        (edge.source_node_id, edge.source_port)
        for edge in graph.edges
        if edge.target_node_id == node_id
    ]


def test_published_graph_wires_review_gate_before_publish_and_writes() -> None:
    graph = _graph()
    labels = _by_label(graph)
    definitions = [node.definition_id for node in graph.nodes]
    assert definitions.count("betty.research.publish") == 2
    assert definitions.count("betty.research.review_gate") == 1
    assert definitions.count("human.approval") == 1
    assert definitions.count("table.record.upsert") == 2
    assert definitions.count("notification.send") == 1

    brief = next(node for node in graph.nodes if node.definition_id == "research.brief")
    publish_findings = labels["Recompute guarded findings"]
    approval = labels["Reviewer approves publication"]
    gate = labels["Require complete review"]
    gate_ok = labels["Review gate passed?"]
    publish_briefs = labels["Recompute guarded brief"]

    # Order: staged brief -> findings publisher -> reviewer -> gate -> brief publisher.
    assert brief.id in _ancestors(graph, publish_findings.id)
    assert publish_findings.id in _ancestors(graph, approval.id)
    assert _incoming(graph, gate.id) == [(approval.id, "approved")]
    assert gate.id in _ancestors(graph, publish_briefs.id)
    assert _incoming(graph, labels["For each finding row"].id) == [(gate_ok.id, "true")]

    # Every write and the notification is downstream of approval and the gate.
    for node in graph.nodes:
        if node.definition_id in WRITES:
            ancestors = _ancestors(graph, node.id)
            assert approval.id in ancestors, node.label
            assert gate.id in ancestors, node.label
            assert gate_ok.id in ancestors, node.label

    # Held branches answer the run and reach no write.
    for label in (
        "Hold refused brief",
        "Hold rejected publication",
        "Hold publication at review gate",
    ):
        held = labels[label]
        assert not any(
            held.id in _ancestors(graph, node.id)
            for node in graph.nodes
            if node.definition_id in WRITES
        )
    assert _incoming(graph, labels["Hold rejected publication"].id) == [(approval.id, "rejected")]

    # The reviewer named at install is the only approver and the notification recipient.
    assert approval.config["approvers"] == [str(REVIEWER)]
    notification = next(node for node in graph.nodes if node.definition_id == "notification.send")
    assert notification.config["recipients"] == [str(REVIEWER)]

    # Brief publication is bound to the reviewed snapshot fingerprint, never graph rows.
    fingerprint = [
        binding
        for binding in graph.bindings
        if binding.target_node_id == publish_briefs.id
        and binding.target_field == "review_fingerprint"
    ]
    assert len(fingerprint) == 1
    assert fingerprint[0].source.node_id == publish_findings.id
    assert fingerprint[0].source.field_path == ("review_fingerprint",)
    for publisher in (publish_findings, publish_briefs):
        assert publisher.config["table"]["table_id"] == str(TABLES["observations"][0])
        assert publisher.config["findings_table"]["table_id"] == str(TABLES["findings"][0])


def test_export_graph_carries_placeholders_not_real_pins() -> None:
    graph = research_pipeline.export_graph()
    approval = next(node for node in graph.nodes if node.definition_id == "human.approval")
    assert approval.config["approvers"] == [str(research_pipeline.PLACEHOLDER_REVIEWER)]
    pins = {
        node.config[field]["table_id"]
        for node in graph.nodes
        for field in ("table", "findings_table")
        if field in node.config
    }
    assert pins == {"00000000-0000-0000-0000-000000000000"}


def test_publication_pins_are_all_or_nothing() -> None:
    with pytest.raises(research_pipeline.PublicationPinsError):
        research_pipeline.build_graph(
            analyst_profile_id=uuid.UUID(int=1), checker_profile_id=uuid.UUID(int=2), tables=TABLES
        )
    with pytest.raises(research_pipeline.PublicationPinsError):
        research_pipeline.build_graph(
            analyst_profile_id=uuid.UUID(int=1),
            checker_profile_id=uuid.UUID(int=2),
            tables={"observations": TABLES["observations"]},
            reviewer_user_id=REVIEWER,
        )
    staged = research_pipeline.build_graph(
        analyst_profile_id=uuid.UUID(int=1), checker_profile_id=uuid.UUID(int=2)
    )
    assert not any(node.definition_id in WRITES for node in staged.nodes)


@pytest.mark.anyio
async def test_published_graph_passes_the_full_graph_validator(
    mock_db_session, monkeypatch
) -> None:
    async def resources_are_synthetically_resolved(_db, _ctx, _graph, _definitions):
        return []

    monkeypatch.setattr(
        graph_validation, "_resource_problems", resources_are_synthetically_resolved
    )
    graph = _graph()
    ctx = AuthContext(
        user_id=uuid.uuid4(), organization_id=uuid.uuid4(), role=OrgRoleName.OWNER.value
    )
    validated = await graph_validation.validate_graph(mock_db_session, ctx, graph)
    assert validated.entry_node_id == graph.entry_node_id
    assert len(validated.nodes) == len(graph.nodes)


def _finding(row_id: str, **overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": row_id,
        "status": "verified",
        "check_status": "verified",
        "privacy_status": "pass",
        "figure_status": "value",
        "n": 12,
    }
    row.update(overrides)
    return row


def _gate(findings: list[dict[str, object]], reviewed: list[str], approved: bool = True):
    result = asyncio.run(
        gate_handle(
            ResearchReviewGateConfig(reviewer="privacy_reviewer"),
            ResearchReviewGateInput(
                findings=findings, reviewed_finding_ids=reviewed, approved=approved
            ),
        )
    )
    return result.output


def _reviewed_ids(graph: WorkflowGraph, rows: list[dict[str, object]]) -> list[str]:
    """Run the graph's own data.map projection, as the run would feed the gate."""
    labels = _by_label(graph)
    config = DataMapConfig.model_validate(labels["List publishable finding ids"].config)
    result = asyncio.run(map_handle(config, DataMapInput(source=rows)))
    return result.output.values["reviewed_finding_ids"]


def test_approved_complete_review_passes_the_gate() -> None:
    rows = [_finding("a" * 32), _finding("b" * 32), _finding("c" * 32, status="disputed")]
    reviewed = _reviewed_ids(_graph(), rows)
    assert reviewed == ["a" * 32, "b" * 32]
    output = _gate(rows, reviewed)
    assert (output.approved, output.reason) == (True, "approved")


def test_rejected_or_incomplete_review_is_held() -> None:
    rows = [_finding("a" * 32), _finding("b" * 32)]
    assert _gate(rows, ["a" * 32, "b" * 32], approved=False).reason == "review_declined"
    assert _gate(rows, ["a" * 32]).reason == "review_incomplete"
    assert _gate(rows, []).approved is False


def test_privacy_held_batch_has_no_publishable_findings() -> None:
    # Every finding privacy-blocked or withheld (the n<5 floor's stored shape):
    # the projection is empty and the gate holds, so nothing downstream can write.
    rows = [
        _finding("a" * 32, privacy_status="block", n=3),
        _finding("b" * 32, figure_status="withheld", n=3),
    ]
    reviewed = _reviewed_ids(_graph(), rows)
    assert reviewed == []
    output = _gate(rows, reviewed)
    assert (output.approved, output.reason) == (False, "no_publishable_findings")


def _obs(i: int, n: int = 7, metric: str = "alpha metric") -> dict[str, object]:
    return {
        "row_id": "%032x" % (0xABC000 + i),
        "source_group": "synthetic",
        "collected_on": "2026-12-01",
        "country": "SG",
        "metric": metric,
        "as_of_month": "2026-11",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "raw_value": n,
        "figure": n,
        "n": n,
        "unit": "count",
        "source_url": f"https://example.test/statistics/household-survey/rec{chr(97 + i)}",
        "binding_key": "SG:household_income",
        "retrieved_at": "2026-12-01T00:00:00Z",
        "exported_at": "2026-12-02T00:00:00Z",
        "content_sha256": "a" * 64,
        "checksum_sha256": hashlib.sha256(f"{metric}|{i}".encode()).hexdigest(),
    }


def test_publish_enforces_the_privacy_floor_before_the_gate(tmp_path, monkeypatch) -> None:
    copy = tmp_path / "held-copy.json"
    copy.write_text(json.dumps({"names": ["Quill Synthetic Group"]}), encoding="utf-8")
    sing = tmp_path / "held-singapore.json"
    sing.write_text(
        json.dumps({"singapore": {"demand": {"accounts": []}, "positioning": {"rivals": []}}}),
        encoding="utf-8",
    )
    monkeypatch.setenv("BETTY_HELD_NAMES_FILE", str(copy))
    monkeypatch.setenv("BETTY_HELD_SINGAPORE_ROWS_FILE", str(sing))
    monkeypatch.setenv("BETTY_RESEARCH_SOURCE_HOSTS", "example.test")
    org = "00000000-0000-4000-8000-00000000000e"

    # n=3 is under the floor: withheld by the guard, never corroborated, gate holds.
    small = publication.publish_findings([_obs(i, n=3) for i in range(5)], [], organization_id=org)
    assert small == []
    assert _gate(small, _reviewed_ids(_graph(), small)).reason == "no_publishable_findings"

    # n=7 with five distinct supports publishes one verified, privacy-passing finding.
    counted = publication.publish_findings([_obs(i) for i in range(5)], [], organization_id=org)
    assert len(counted) == 1
    assert counted[0]["privacy_status"] == "pass" and counted[0]["n"] >= 5
    reviewed = _reviewed_ids(_graph(), counted)
    assert _gate(counted, reviewed).approved is True
