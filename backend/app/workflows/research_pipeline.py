"""The BEE research chain graph: one definition, used by the export and the installer.

Run input: a staged payload ref, never the payload. Chain: core.input, research.intake,
research.guard, research.analyse (analyst model), research.cross_check (cross-checker model),
research.privacy_review, research.brief, core.output. Each step takes the previous step's status
and a staged ref, and gates on it. Time comes from the server: the caller supplies no clock.

The analyst and the cross-checker run on two different model profiles. The graph refuses to build
with the same profile for both, so a checker can never be the analyst's own model. The export
carries two placeholder profile ids; the installer supplies the organization's.
"""

import uuid
from itertools import pairwise
from typing import Any

from app.workflows.contracts.io import Binding, NodeOutputRef
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph

SLUG = "betty-research-chain"
NAME = "Betty research chain"
PLACEHOLDER_ANALYST = uuid.UUID(int=1)
PLACEHOLDER_CHECKER = uuid.UUID(int=2)


class SameModelProfileError(ValueError):
    """The analyst and the cross-checker were given the same model profile."""


def _node(definition_id: str, config: dict[str, Any] | None = None) -> NodeInstance:
    return NodeInstance(
        id=uuid.uuid4(),
        definition_id=definition_id,
        definition_version=1,
        config=config or {},
        layout=NodePosition(x=0, y=0),
    )


def build_graph(*, analyst_profile_id: uuid.UUID, checker_profile_id: uuid.UUID) -> WorkflowGraph:
    """The research chain for two distinct model profiles: the analyst's and the cross-checker's."""
    if analyst_profile_id == checker_profile_id:
        raise SameModelProfileError("The cross-checker must use a different model than the analyst")
    entry = _node("core.input")
    intake = _node("research.intake")
    guard = _node("research.guard")
    analyse = _node("research.analyse", {"model_profile_id": str(analyst_profile_id)})
    cross = _node("research.cross_check", {"model_profile_id": str(checker_profile_id)})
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

    bindings: list[Binding] = [
        bind(intake, "payload_ref", ref(entry, "payload", "payload_ref")),
        bind(guard, "upstream_status", ref(intake, "status")),
        bind(guard, "upstream_code", ref(intake, "code")),
        bind(guard, "stage_ref", ref(intake, "stage_ref")),
        bind(analyse, "upstream_status", ref(guard, "status")),
        bind(analyse, "upstream_code", ref(guard, "code")),
        bind(analyse, "stage_ref", ref(guard, "stage_ref")),
        bind(cross, "upstream_status", ref(analyse, "status")),
        bind(cross, "upstream_code", ref(analyse, "code")),
        bind(cross, "findings_ref", ref(analyse, "stage_ref")),
        bind(cross, "observations_ref", ref(guard, "stage_ref")),
        bind(privacy, "upstream_status", ref(cross, "status")),
        bind(privacy, "upstream_code", ref(cross, "code")),
        bind(privacy, "stage_ref", ref(cross, "stage_ref")),
        bind(brief, "upstream_status", ref(privacy, "status")),
        bind(brief, "upstream_code", ref(privacy, "code")),
        bind(brief, "stage_ref", ref(privacy, "stage_ref")),
        bind(out, "structured", ref(brief)),
    ]
    return WorkflowGraph(entry_node_id=entry.id, nodes=chain, edges=edges, bindings=tuple(bindings))


def export_graph() -> WorkflowGraph:
    """The exportable form, with placeholder profiles; the installer replaces them."""
    return build_graph(
        analyst_profile_id=PLACEHOLDER_ANALYST, checker_profile_id=PLACEHOLDER_CHECKER
    )
