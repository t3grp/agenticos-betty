"""Structure checks on the v6 research drafts (#222). Reads the JSON only; no engine needed.

Rules: every storable write and notification follows a betty.research.publish step; no graph
literal or config sets a guard-owned field; held names and file paths never appear in a graph;
the unresolved list names every deployment reference.
"""

import json
from pathlib import Path

V6 = Path(__file__).resolve().parents[3] / "workflows" / "betty-research" / "v6"
PUBLISH = "betty.research.publish"
WRITES = {"table.record.upsert"}
GUARD_OWNED = {"figure_status", "withheld_reason", "privacy_status"}
HELD_MARKERS = ("Synthetic Alpha", "Quill Synthetic", "Vexa", "Zyx", "BETTY_HELD", "held-copy", "held-singapore")


def _load(name: str) -> dict:
    return json.loads((V6 / f"{name}.v6.workflow.json").read_text(encoding="utf-8"))


def _ancestors(graph: dict, node_id: str) -> set[str]:
    """Nodes that must run before this one. A loop body also runs after the loop's own inputs."""
    parents: dict[str, set[str]] = {}
    for edge in graph["edges"]:
        parents.setdefault(edge["target_node_id"], set()).add(edge["source_node_id"])
    scope_of = {n["id"]: n.get("scope_id") for n in graph["nodes"]}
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
    for name in ("analyst", "privacy-reviewer", "brief-writer"):
        graph = _load(name)["graph"]
        publishers = {n["id"] for n in graph["nodes"] if n["definition_id"] == PUBLISH}
        assert publishers, f"{name}: no guard step"
        for node in graph["nodes"]:
            if node["definition_id"] in WRITES | {"notification.send"}:
                assert _ancestors(graph, node["id"]) & publishers, f"{name}: {node['label']} is not after the guard"


def test_no_graph_literal_or_config_sets_a_guard_owned_field() -> None:
    for name in ("analyst", "cross-checker", "privacy-reviewer", "brief-writer"):
        graph = _load(name)["graph"]
        for binding in graph["bindings"]:
            if binding["source"]["kind"] == "literal":
                assert binding["target_field"] not in GUARD_OWNED, f"{name}: literal sets {binding['target_field']}"
        for node in graph["nodes"]:
            text = json.dumps(node["config"])
            for field in GUARD_OWNED:
                assert f'"{field}"' not in text, f"{name}: config names {field}"


def test_held_names_and_held_paths_never_appear_in_a_graph() -> None:
    """Node configs and bindings carry no held name and no held-file reference (notes may name the env var)."""
    for name in ("analyst", "cross-checker", "privacy-reviewer", "brief-writer"):
        doc = _load(name)
        graph_text = json.dumps({"nodes": doc["graph"]["nodes"], "bindings": doc["graph"]["bindings"]})
        for marker in HELD_MARKERS:
            assert marker not in graph_text, f"{name}: graph contains {marker!r}"


def test_unresolved_list_names_every_deployment_reference() -> None:
    needed = ("table", "column", "recipient", "held-name", "guard")
    for name in ("analyst", "cross-checker", "privacy-reviewer", "brief-writer"):
        unresolved = " | ".join(_load(name)["unresolved"]).lower()
        for word in needed:
            assert word in unresolved, f"{name}: unresolved list lacks {word}"
