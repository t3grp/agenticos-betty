"""The BEE intake, promote and write graph: one definition, used by the export and the installer.

Run input: a payload ref, a clock and a run id, never the payload. Chain: core.input, bee.intake, bee.promote, one bee.write_table per data table, bee.write_pointer
(the pointer and run log, last), core.output. Every write step is gated on the promote status, so a
refused plan fails the run before any write. Table pins are org-specific, so the export carries
nil ids and the installer supplies the real ones.
"""

import uuid
from collections.abc import Mapping
from itertools import pairwise
from typing import Any

from app.workflows.contracts.io import Binding, NodeOutputRef, TableIORef
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph

SLUG = "bee-intake-promote"
NAME = "BEE intake and promote"
DATA_TABLES = ("bee_sources", "bee_observations", "bee_inventory")
SYNC_TABLE = "bee_sync_runs"
NIL = uuid.UUID(int=0)


def _node(definition_id: str, config: dict[str, Any] | None = None) -> NodeInstance:
    return NodeInstance(
        id=uuid.uuid4(),
        definition_id=definition_id,
        definition_version=1,
        config=config or {},
        layout=NodePosition(x=0, y=0),
    )


def _pin(table_id: uuid.UUID, schema_version: int) -> dict[str, Any]:
    return {
        "table": TableIORef(table_id=table_id, schema_version=schema_version).model_dump(
            mode="json"
        )
    }


def build_graph(tables: Mapping[str, tuple[uuid.UUID, int]]) -> WorkflowGraph:
    """The graph for the given tables: name to (table id, schema version), for each spec table."""
    entry = _node("core.input")
    snapshot = _node("bee.read_pointer", _pin(*tables[SYNC_TABLE]))
    intake = _node("bee.intake", {})
    current = _node("bee.read_pointer", _pin(*tables[SYNC_TABLE]))
    promote = _node("bee.promote", {})
    writers = {
        name: _node("bee.write_table", {**_pin(*tables[name]), "spec_table": name})
        for name in DATA_TABLES
    }
    pointer = _node("bee.write_pointer", _pin(*tables[SYNC_TABLE]))
    out = _node("core.output")
    chain = (entry, snapshot, intake, current, promote, *writers.values(), pointer, out)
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
        bind(snapshot, "after", ref(entry, "payload", "payload_ref")),
        bind(intake, "payload_ref", ref(entry, "payload", "payload_ref")),
        bind(intake, "checked_at", ref(entry, "payload", "checked_at")),
        bind(current, "after", ref(intake, "revision")),
        bind(promote, "intake", ref(intake)),
        # The snapshot is what the run was planned against; the current read is what it finds
        # just before promoting. A difference refuses the promotion and writes nothing.
        bind(promote, "planned_against", ref(snapshot, "revision")),
        bind(promote, "active_revision", ref(current, "revision")),
        bind(promote, "run_id", ref(entry, "payload", "run_id")),
        bind(promote, "now", ref(entry, "payload", "checked_at")),
    ]
    for name, node in writers.items():
        bindings += [
            bind(node, "plan_status", ref(promote, "status")),
            bind(node, "stage_ref", ref(intake, "stage_refs", name)),
            bind(node, "revision", ref(intake, "revision")),
            bind(node, "checked_at", ref(entry, "payload", "checked_at")),
        ]
    bindings += [
        bind(pointer, "plan_status", ref(promote, "status")),
        bind(pointer, "planned_against", ref(snapshot, "revision")),
        bind(pointer, "intake", ref(intake)),
        bind(pointer, "run_id", ref(entry, "payload", "run_id")),
        bind(pointer, "now", ref(entry, "payload", "checked_at")),
        bind(out, "structured", ref(pointer)),
    ]
    return WorkflowGraph(entry_node_id=entry.id, nodes=chain, edges=edges, bindings=tuple(bindings))


def export_graph() -> WorkflowGraph:
    """The exportable form: every table pinned to nil, to be replaced at install."""
    tables = dict.fromkeys((*DATA_TABLES, SYNC_TABLE), (NIL, 1))
    return build_graph(tables)
