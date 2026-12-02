"""Structure checks on the v7 research drafts (#222). Reads the JSON only; no engine needed.

Rules: every storable write and notification follows a betty.research.publish step; no graph
literal or config sets a guard-owned field; held names and held-file paths never appear in a graph;
the unresolved list names every deployment reference.
"""

import json
from pathlib import Path

V7 = Path(__file__).resolve().parents[3] / "workflows" / "betty-research" / "v7"
PUBLISH = "betty.research.publish"
WRITES = {"table.record.upsert"}
GUARD_OWNED = {"figure_status", "withheld_reason", "privacy_status"}
HELD_MARKERS = ("Synthetic Alpha", "Quill Synthetic", "Vexa", "Zyx", "BETTY_HELD", "held-copy", "held-singapore")
DRAFTS = ("analyst", "brief-writer")


def _load(name: str) -> dict:
    return json.loads((V7 / f"{name}.v7.workflow.json").read_text(encoding="utf-8"))


def _ancestors(graph: dict, node_id: str) -> set[str]:
    """Nodes that must run before this one. A loop body also runs after its loop node."""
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


def test_every_storable_write_follows_the_guard() -> None:
    for name in DRAFTS:
        graph = _load(name)["graph"]
        publishers = {n["id"] for n in graph["nodes"] if n["definition_id"] == PUBLISH}
        assert publishers, f"{name}: no guard step"
        for node in graph["nodes"]:
            if node["definition_id"] in WRITES | {"notification.send"}:
                assert _ancestors(graph, node["id"]) & publishers, f"{name}: {node['label']} is not after the guard"


def test_no_graph_removes_the_guard_or_sets_a_guard_owned_field() -> None:
    for name in DRAFTS:
        graph = _load(name)["graph"]
        kinds = {n["definition_id"] for n in graph["nodes"]}
        assert kinds.isdisjoint({"code.python.sandbox", "llm.call"}), f"{name}: graph-side decision step present"
        for binding in graph["bindings"]:
            if binding["source"]["kind"] == "literal":
                assert binding["target_field"] not in GUARD_OWNED, f"{name}: literal sets {binding['target_field']}"
        for node in graph["nodes"]:
            text = json.dumps(node["config"])
            for field in GUARD_OWNED:
                assert f'"{field}"' not in text, f"{name}: config names {field}"


def test_graph_passes_no_rows_into_the_guard() -> None:
    """The guard step loads its own rows; a binding into it would let a graph supply candidates."""
    for name in DRAFTS:
        graph = _load(name)["graph"]
        publishers = {n["id"] for n in graph["nodes"] if n["definition_id"] == PUBLISH}
        for binding in graph["bindings"]:
            assert binding["target_node_id"] not in publishers, f"{name}: binding feeds the guard step"


def test_held_names_and_held_paths_never_appear_in_a_graph() -> None:
    for name in DRAFTS:
        doc = _load(name)
        graph_text = json.dumps({"nodes": doc["graph"]["nodes"], "bindings": doc["graph"]["bindings"]})
        for marker in HELD_MARKERS:
            assert marker not in graph_text, f"{name}: graph contains {marker!r}"


def test_unresolved_list_names_every_deployment_reference() -> None:
    needed = ("table", "recipient", "held-name", "source host")
    for name in DRAFTS:
        unresolved = " | ".join(_load(name)["unresolved"]).lower()
        for word in needed:
            assert word in unresolved, f"{name}: unresolved list lacks {word}"


def test_table_and_recipient_references_are_runtime_slots_not_uuids() -> None:
    """No table ID or recipient is fixed in a draft: preflight resolves each slot at install."""
    for name in DRAFTS:
        graph = _load(name)["graph"]
        for node in graph["nodes"]:
            table = node["config"].get("table")
            if table:
                assert table["table_id"].startswith("{{slot:") and table["table_id"].endswith("_table_id}}"), (
                    f"{name}: {node['label']} has a fixed table id"
                )
            for recipient in node["config"].get("recipients", []):
                assert recipient.startswith("{{slot:"), f"{name}: recipient is a fixed value"


def test_publish_steps_read_observations_and_check_stored_findings() -> None:
    """Both modes name the observations and the stored findings; neither takes stored flags on trust."""
    for name in DRAFTS:
        graph = _load(name)["graph"]
        for node in graph["nodes"]:
            if node["definition_id"] == PUBLISH:
                assert node["config"]["table"]["table_id"] == "{{slot:observations_table_id}}", name
                assert node["config"]["findings_table"]["table_id"] == "{{slot:findings_table_id}}", name


def test_publish_steps_leave_through_the_out_port() -> None:
    """The step declares an output port named out; every edge from it must use that port."""
    for name in DRAFTS:
        graph = _load(name)["graph"]
        publishers = {n["id"] for n in graph["nodes"] if n["definition_id"] == PUBLISH}
        for edge in graph["edges"]:
            if edge["source_node_id"] in publishers:
                assert edge["source_port"] == "out", name
