"""The BEE research chain graph: one definition, used by the export and the installer.

Run input: a payload ref and a clock, never the payload. Chain: core.input, research.intake,
research.guard, research.analyse, research.cross_check, research.privacy_review, research.brief,
core.output. Each step takes the previous step's status and ref, and gates on it: a refused step
fails the run at the next one. The chain writes no table; it stages refs, which expire and are
swept by the retention job. Nothing is published to a table here.
"""

import uuid
from itertools import pairwise
from typing import Any

from app.workflows.contracts.io import Binding, NodeOutputRef
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph

SLUG = "betty-research-chain"
NAME = "Betty research chain"


def _node(definition_id: str) -> NodeInstance:
    return NodeInstance(
        id=uuid.uuid4(),
        definition_id=definition_id,
        definition_version=1,
        config={},
        layout=NodePosition(x=0, y=0),
    )


def build_graph() -> WorkflowGraph:
    """The research chain as a graph. It needs no table pins."""
    entry = _node("core.input")
    intake = _node("research.intake")
    guard = _node("research.guard")
    analyse = _node("research.analyse")
    cross = _node("research.cross_check")
    privacy = _node("research.privacy_review")
    brief = _node("research.brief")
    out = _node("core.output")
    chain = (entry, intake, guard, analyse, cross, privacy, brief, out)
    edges = tuple(
        Edge(
            id=uuid.uuid4(),
            source_node_id=a.id,
            source_port="out",
            target_node_id=b.id,
            target_port="in",
        )
        for a, b in pairwise(chain)
    )

    def ref(node: NodeInstance, *path: str) -> NodeOutputRef:
        return NodeOutputRef(node_id=node.id, port="out", field_path=path)

    def bind(target: NodeInstance, field: str, source: Any) -> Binding:
        return Binding(target_node_id=target.id, target_field=field, source=source)

    checked_at = ref(entry, "payload", "checked_at")
    bindings: list[Binding] = [
        bind(intake, "payload_ref", ref(entry, "payload", "payload_ref")),
        bind(intake, "checked_at", checked_at),
        bind(guard, "upstream_status", ref(intake, "status")),
        bind(guard, "stage_ref", ref(intake, "stage_ref")),
        bind(guard, "checked_at", checked_at),
        bind(analyse, "upstream_status", ref(guard, "status")),
        bind(analyse, "stage_ref", ref(guard, "stage_ref")),
        bind(analyse, "checked_at", checked_at),
        bind(cross, "upstream_status", ref(analyse, "status")),
        bind(cross, "findings_ref", ref(analyse, "stage_ref")),
        bind(cross, "observations_ref", ref(guard, "stage_ref")),
        bind(cross, "checked_at", checked_at),
        bind(privacy, "upstream_status", ref(cross, "status")),
        bind(privacy, "stage_ref", ref(cross, "stage_ref")),
        bind(privacy, "checked_at", checked_at),
        bind(brief, "upstream_status", ref(privacy, "status")),
        bind(brief, "stage_ref", ref(privacy, "stage_ref")),
        bind(brief, "checked_at", checked_at),
        bind(out, "structured", ref(brief)),
    ]
    return WorkflowGraph(entry_node_id=entry.id, nodes=chain, edges=edges, bindings=tuple(bindings))


def export_graph() -> WorkflowGraph:
    """The exportable form. It has no table pins, so it installs unchanged into any organization."""
    return build_graph()
