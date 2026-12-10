"""Portable v7 workflow drafts are gated, resource-stripped, and never activated here."""

import json
import uuid
from pathlib import Path

import pytest

from app.core.permissions import AuthContext, OrgRoleName
from app.schemas.workflow_portable import WorkflowExport
from app.workflows.graph import validate as graph_validation
from app.workflows.graph.errors import GraphValidationError
from app.workflows.graph.joins import evaluate_join, runs_whenever
from app.workflows.graph.model import WorkflowGraph
from app.workflows.graph.validate import analyze_graph

V7 = Path(__file__).resolve().parents[3] / "workflows" / "betty-research" / "v7"
PUBLISH = "betty.research.publish"
WRITES = {"table.record.upsert", "notification.send"}
HELD_MARKERS = (
    "Synthetic Alpha",
    "Quill Synthetic",
    "Vexa",
    "Zyx",
    "BETTY_HELD",
    "held-copy",
    "held-singapore",
)
CADENCES = {
    "analyst": "30 5 * * *",
    "cross-checker": "0 6 * * *",
    "privacy-reviewer": "30 6 * * *",
    "brief-writer": "0 7 * * *",
}


def _load(name: str) -> dict:
    doc = json.loads((V7 / f"{name}.v7.workflow.json").read_text(encoding="utf-8"))
    WorkflowExport.model_validate(doc)
    WorkflowGraph.model_validate(doc["graph"])
    return doc


def _ancestors(graph: dict, node_id: str) -> set[str]:
    parents: dict[str, set[str]] = {}
    for edge in graph["edges"]:
        parents.setdefault(edge["target_node_id"], set()).add(edge["source_node_id"])
    for node in graph["nodes"]:
        if node.get("scope_id"):
            parents.setdefault(node["id"], set()).add(node["scope_id"])
    seen: set[str] = set()
    stack = list(parents.get(node_id, ()))
    while stack:
        current = stack.pop()
        if current not in seen:
            seen.add(current)
            stack.extend(parents.get(current, ()))
    return seen


def _synthetic_resolved_graph(name: str) -> dict:
    doc = _load(name)
    graph = json.loads(json.dumps(doc["graph"]))
    nodes = {node["id"]: node for node in graph["nodes"]}
    for pin in doc["unresolved"]:
        node = nodes[pin["node_id"]]
        config = node["config"]
        resource_id = uuid.uuid5(
            uuid.NAMESPACE_URL, f"betty-research-test/{name}/{pin['node_id']}/{pin['field']}"
        )
        if pin["kind"] == "table":
            config[pin["field"]] = {
                "table_id": str(resource_id),
                "column_ids": None,
                "schema_version": 1,
            }
        elif pin["kind"] == "agent":
            config[pin["field"]] = {
                "agent_id": str(resource_id),
                "version_id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{resource_id}/version")),
            }
        elif pin["kind"] == "member" and pin["field"] == "recipients.0":
            config["recipients"] = [str(resource_id)]
        else:
            raise AssertionError(f"Unexpected unresolved test resource: {pin}")
    return graph


async def _validate_synthetic_graph(
    graph_data: dict, mock_db_session, monkeypatch
) -> WorkflowGraph:
    async def resources_are_synthetically_resolved(_db, _ctx, _graph, _definitions):
        return []

    monkeypatch.setattr(
        graph_validation, "_resource_problems", resources_are_synthetically_resolved
    )
    graph = WorkflowGraph.model_validate(graph_data)
    ctx = AuthContext(
        user_id=uuid.uuid4(), organization_id=uuid.uuid4(), role=OrgRoleName.OWNER.value
    )
    return await graph_validation.validate_graph(mock_db_session, ctx, graph)


def test_all_four_workflow_exports_are_portable_drafts_with_proposed_daily_cadence() -> None:
    assert set(CADENCES) == {"analyst", "cross-checker", "privacy-reviewer", "brief-writer"}
    for name, cron in CADENCES.items():
        doc = _load(name)
        assert doc["name"] == f"betty-research-{name}"
        assert doc["settings"]["timezone"] == "Asia/Singapore"
        triggers = [
            node for node in doc["graph"]["nodes"] if node["definition_id"] == "trigger.schedule"
        ]
        assert len(triggers) == 1 and triggers[0]["config"]["cron_expression"] == cron
        assert "status" not in doc


def test_every_table_write_and_notification_is_downstream_of_server_publication() -> None:
    for name in CADENCES:
        graph = _load(name)["graph"]
        publishers = {node["id"] for node in graph["nodes"] if node["definition_id"] == PUBLISH}
        for node in graph["nodes"]:
            if node["definition_id"] in WRITES:
                assert _ancestors(graph, node["id"]) & publishers, (
                    f"{name}: {node['label']} bypasses publish"
                )


@pytest.mark.anyio
async def test_all_generated_exports_pass_the_full_graph_validator_with_synthetic_resources(
    mock_db_session, monkeypatch
) -> None:
    for name in CADENCES:
        graph = _synthetic_resolved_graph(name)
        reviewers = [node for node in graph["nodes"] if node["definition_id"] == "agent.run"]
        validated = await _validate_synthetic_graph(graph, mock_db_session, monkeypatch)
        assert str(validated.entry_node_id) == graph["entry_node_id"]
        if name == "analyst":
            assert reviewers == []
            continue
        assert reviewers


@pytest.mark.anyio
async def test_full_graph_validator_rejects_a_disconnected_reviewer(
    mock_db_session, monkeypatch
) -> None:
    graph = _synthetic_resolved_graph("cross-checker")
    findings_publisher = next(
        node["id"]
        for node in graph["nodes"]
        if node["definition_id"] == PUBLISH and node["config"].get("mode") == "findings"
    )
    reviewer = next(node for node in graph["nodes"] if node["definition_id"] == "agent.run")
    disconnected = {
        **graph,
        "edges": [
            edge
            for edge in graph["edges"]
            if not (
                edge["source_node_id"] == findings_publisher
                and edge["target_node_id"] == reviewer["id"]
            )
        ],
    }

    with pytest.raises(GraphValidationError) as excinfo:
        await _validate_synthetic_graph(disconnected, mock_db_session, monkeypatch)
    assert any(
        field["field"] == f"nodes.{reviewer['id']}"
        and field["message"] == "This node is not reachable from the entry node"
        for field in excinfo.value.details["fields"]
    )


@pytest.mark.security
def test_privacy_reviewer_runs_only_after_checker_approval_under_engine_join_semantics() -> None:
    graph_data = _load("brief-writer")["graph"]
    graph = WorkflowGraph.model_validate(graph_data)
    analysis = analyze_graph(graph)
    by_label = {node.label: node for node in graph.nodes}
    checker_if = by_label["Cross Checker approved?"]
    privacy = by_label["Review privacy of current findings"]
    incoming = analysis.incoming[privacy.id]

    assert len(incoming) == 1
    (wire,) = incoming
    assert (wire.source_node_id, wire.source_port) == (checker_if.id, "true")
    assert runs_whenever(analysis, checker_if.id, privacy.id)
    assert all((checker_if.id, "true") in term for term in analysis.conditions[privacy.id].terms)
    findings_publisher = next(
        node
        for node in graph.nodes
        if node.definition_id == PUBLISH and node.config.get("mode") == "findings"
    )
    rejected_checker_states = [
        "dead" if (item.source_node_id, item.source_port) == (checker_if.id, "true") else "live"
        for item in incoming
    ]
    assert evaluate_join(rejected_checker_states, wait_for_all=False) == "skip"

    # Recreate the old direct publisher edge: the publisher is live even when the
    # checker takes false, so the engine's OR join would incorrectly start privacy.
    publisher_edge = {
        "id": str(uuid.uuid5(uuid.NAMESPACE_URL, "betty-research-test/old-privacy-publisher-edge")),
        "source_node_id": str(findings_publisher.id),
        "source_port": "out",
        "target_node_id": str(privacy.id),
        "target_port": "in",
    }
    regressed = WorkflowGraph.model_validate(
        {
            **graph_data,
            "edges": [*graph_data["edges"], publisher_edge],
        }
    )
    regressed_analysis = analyze_graph(regressed)
    regressed_states = [
        "dead" if (item.source_node_id, item.source_port) == (checker_if.id, "true") else "live"
        for item in regressed_analysis.incoming[privacy.id]
    ]
    assert len(regressed_states) == 2
    assert evaluate_join(regressed_states, wait_for_all=False) == "run"

    prompt = next(
        binding
        for binding in graph_data["bindings"]
        if binding["target_node_id"] == str(privacy.id) and binding["target_field"] == "prompt"
    )
    prompt_sources = [
        part
        for part in prompt["source"]["parts"]
        if isinstance(part, dict) and part.get("kind") == "node_output"
    ]
    assert [part["node_id"] for part in prompt_sources] == [str(findings_publisher.id)]


def test_brief_publication_waits_for_complete_checker_and_privacy_reviews() -> None:
    graph = _load("brief-writer")["graph"]
    gates = {
        node["id"]
        for node in graph["nodes"]
        if node["definition_id"] == "betty.research.review_gate"
    }
    brief_publishers = {
        node["id"]
        for node in graph["nodes"]
        if node["definition_id"] == PUBLISH and node["config"].get("mode") == "briefs"
    }
    assert len(gates) == 2
    assert len(brief_publishers) == 1
    (brief_publisher,) = brief_publishers
    assert gates <= _ancestors(graph, brief_publisher)
    agent_nodes = {node["id"] for node in graph["nodes"] if node["definition_id"] == "agent.run"}
    assert len(agent_nodes) == 2
    for gate in gates:
        assert _ancestors(graph, gate) & agent_nodes
        assert any(
            binding["target_node_id"] == gate and binding["target_field"] == "reviewed_finding_ids"
            for binding in graph["bindings"]
        )


def test_review_only_workflows_do_not_write_or_notify() -> None:
    for name in ("cross-checker", "privacy-reviewer"):
        graph = _load(name)["graph"]
        assert not any(node["definition_id"] in WRITES for node in graph["nodes"])
        assert any(node["definition_id"] == "betty.research.review_gate" for node in graph["nodes"])


def test_unresolved_pins_are_typed_and_no_deployment_id_or_slot_is_left_in_the_graph() -> None:
    for name in CADENCES:
        doc = _load(name)
        graph = doc["graph"]
        assert doc["unresolved"]
        assert all({"node_id", "step", "field", "kind"} <= set(pin) for pin in doc["unresolved"])
        assert {pin["kind"] for pin in doc["unresolved"]} <= {"table", "agent", "member"}
        assert not any(pin["node_id"] == str(uuid.UUID(int=0)) for pin in doc["unresolved"])
        graph_text = json.dumps(graph, ensure_ascii=False)
        assert "{{slot:" not in graph_text
        assert "00000000-0000-0000-0000-000000000000" not in graph_text
        for node in graph["nodes"]:
            assert "table_id" not in json.dumps(node["config"])
            assert "agent_id" not in json.dumps(node["config"])
            assert not node["config"].get("recipients")


def test_publication_nodes_never_accept_graph_rows_and_briefs_require_server_snapshot() -> None:
    for name in CADENCES:
        graph = _load(name)["graph"]
        publishers = {
            node["id"]: node for node in graph["nodes"] if node["definition_id"] == PUBLISH
        }
        findings_publisher = next(
            node_id
            for node_id, node in publishers.items()
            if node["config"].get("mode") == "findings"
        )
        for node_id, node in publishers.items():
            inputs = [
                binding for binding in graph["bindings"] if binding["target_node_id"] == node_id
            ]
            if node["config"].get("mode") != "briefs":
                assert inputs == []
                continue
            assert len(inputs) == 1
            binding = inputs[0]
            assert binding["target_field"] == "review_fingerprint"
            assert binding["source"] == {
                "kind": "node_output",
                "node_id": findings_publisher,
                "port": "out",
                "field_path": ["review_fingerprint"],
            }


def test_reviewers_and_writers_receive_explicit_server_output_bindings() -> None:
    for name in CADENCES:
        graph = _load(name)["graph"]
        nodes = {node["id"]: node for node in graph["nodes"]}
        publishers = {node["id"] for node in graph["nodes"] if node["definition_id"] == PUBLISH}
        bindings = graph["bindings"]
        for binding in bindings:
            if binding["target_field"] == "prompt":
                assert binding["source"]["kind"] == "template"
                outputs = [
                    part
                    for part in binding["source"]["parts"]
                    if isinstance(part, dict) and part.get("kind") == "node_output"
                ]
                assert len(outputs) == 1
                assert outputs[0]["node_id"] in publishers
                assert outputs[0]["field_path"] == ["rows"]

        for node in graph["nodes"]:
            if node["definition_id"] != "table.record.upsert":
                continue
            input_bindings = {
                binding["target_field"]: binding["source"]
                for binding in bindings
                if binding["target_node_id"] == node["id"]
            }
            assert input_bindings["external_id"]["field_path"] == ["item", "row_id"]
            assert input_bindings["values"]["field_path"] == ["item"]
            assert nodes[input_bindings["external_id"]["node_id"]]["definition_id"] == "loop.item"

        for node in graph["nodes"]:
            if node["definition_id"] != "notification.send":
                continue
            message = next(
                binding["source"]
                for binding in bindings
                if binding["target_node_id"] == node["id"] and binding["target_field"] == "message"
            )
            assert message["field_path"] == ["item", "summary"]


def test_no_graph_literal_sets_privacy_guard_owned_fields_or_contains_held_data() -> None:
    guard_owned = {"figure_status", "withheld_reason", "privacy_status"}
    for name in CADENCES:
        doc = _load(name)
        graph = doc["graph"]
        assert {node["definition_id"] for node in graph["nodes"]}.isdisjoint(
            {"code.python.sandbox", "llm.call"}
        )
        for binding in graph["bindings"]:
            assert (
                binding["source"]["kind"] != "literal" or binding["target_field"] not in guard_owned
            )
        serialized = json.dumps(
            {"nodes": graph["nodes"], "bindings": graph["bindings"]}, ensure_ascii=False
        )
        for marker in HELD_MARKERS:
            assert marker not in serialized
