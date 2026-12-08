"""The exported research chain file matches the graph the code builds, and it is a valid graph."""

import json
from pathlib import Path

import pytest

from app.workflows import research_pipeline
from app.workflows._registry import all_node_definitions, load_builtins
from app.workflows.graph.model import WorkflowGraph

EXPORT = (
    Path(__file__).parents[1]
    / "app"
    / "workflows"
    / "exports"
    / "betty_research_chain.workflow.json"
)
METADATA = {"format", "name", "slug", "notes"}


def _document() -> dict:
    return json.loads(EXPORT.read_text(encoding="utf-8"))


def test_the_export_is_a_valid_graph_matching_the_code_definition() -> None:
    doc = _document()
    assert doc["slug"] == research_pipeline.SLUG
    graph = WorkflowGraph.model_validate({k: v for k, v in doc.items() if k not in METADATA})
    built = research_pipeline.export_graph()
    assert sorted(n.definition_id for n in graph.nodes) == sorted(
        n.definition_id for n in built.nodes
    )
    assert len(graph.edges) == len(built.edges)
    assert len(graph.bindings) == len(built.bindings)


def test_the_export_pins_no_table() -> None:
    graph = WorkflowGraph.model_validate(
        {k: v for k, v in _document().items() if k not in METADATA}
    )
    assert not any("table" in n.config for n in graph.nodes)


def test_every_research_node_in_the_chain_is_registered() -> None:
    load_builtins()
    registered = {d.id for d in all_node_definitions()}
    chain = {n.definition_id for n in research_pipeline.export_graph().nodes}
    assert chain <= registered


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    monkeypatch.setenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", "1")
