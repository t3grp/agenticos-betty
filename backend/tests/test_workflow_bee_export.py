"""The exported BEE workflow file matches the graph the code builds, and it is a valid graph."""

import json
from pathlib import Path

import pytest

from app.workflows import bee_pipeline
from app.workflows.graph.model import WorkflowGraph

EXPORT = (
    Path(__file__).parents[1] / "app" / "workflows" / "exports" / "bee_intake_promote.workflow.json"
)
METADATA = {"format", "name", "slug", "notes"}


def _document() -> dict:
    return json.loads(EXPORT.read_text(encoding="utf-8"))


def test_the_export_is_a_valid_graph_with_the_code_definition_and_no_real_table_ids() -> None:
    doc = _document()
    assert doc["slug"] == bee_pipeline.SLUG
    graph = WorkflowGraph.model_validate({k: v for k, v in doc.items() if k not in METADATA})
    built = bee_pipeline.export_graph()
    assert sorted(n.definition_id for n in graph.nodes) == sorted(
        n.definition_id for n in built.nodes
    )
    assert len(graph.edges) == len(built.edges)
    assert len(graph.bindings) == len(built.bindings)
    pins = [n.config["table"]["table_id"] for n in graph.nodes if "table" in n.config]
    assert pins and set(pins) == {"00000000-0000-0000-0000-000000000000"}


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
