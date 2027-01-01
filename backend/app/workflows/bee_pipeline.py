"""The BEE intake, promote and write graph: one definition, used by the export and the installer.

The graph starts from `trigger.schedule`, twice a day at 06:30 and 18:30 in the workflow's
timezone (the installer and the rollout set `Asia/Singapore`; a workflow with no timezone
setting reads its cron in UTC, so provisioning must set it before publishing). Each tick collects
the approved official statistics itself (`bee.collect`, #511) and the intake reads exactly that
payload; a collection that fails is a failed run that writes nothing. Chain: trigger.schedule,
bee.read_pointer (snapshot), bee.collect, bee.intake, bee.read_pointer (current), bee.promote, one
bee.write_table per data table, bee.write_pointer (the pointer and run log, last), core.output.
With `collect=False` there is no collect step and the intake claims the newest payload staged
through `POST /bee/payloads`: the route for a synthetic acceptance run, which must not touch the
network. Every write step is gated on the promote status, so a refused plan fails the run before any
write, and the pointer moves only in the last step, after every table write. Table pins are
org-specific, so the export carries nil ids and the installer supplies the real ones. Node and edge
ids are deterministic, so reinstalling the same graph is a no-op rather than a new version.
"""

import uuid
from collections.abc import Mapping
from itertools import pairwise
from typing import Any

from app.workflows.contracts.io import Binding, LiteralValue, NodeOutputRef, TableIORef
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph

SLUG = "bee-intake-promote"
NAME = "BEE intake and promote"
DATA_TABLES = ("bee_sources", "bee_observations", "bee_inventory")
SYNC_TABLE = "bee_sync_runs"
NIL = uuid.UUID(int=0)

# Twice daily, read in the workflow's timezone. Provisioning sets TIMEZONE on the workflow
# before publishing; without it the platform reads this cron in UTC.
SCHEDULE_CRON = "30 6,18 * * *"
TIMEZONE = "Asia/Singapore"
# The intake input naming "the newest staged payload" instead of one staged ref.
LATEST_PAYLOAD_REF = "latest"

_NAMESPACE = uuid.uuid5(uuid.NAMESPACE_DNS, "bee-intake-promote.agenticos")


def _id(role: str) -> uuid.UUID:
    return uuid.uuid5(_NAMESPACE, role)


def _node(role: str, definition_id: str, config: dict[str, Any] | None = None) -> NodeInstance:
    return NodeInstance(
        id=_id(role),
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


def build_graph(
    tables: Mapping[str, tuple[uuid.UUID, int]], *, collect: bool = True
) -> WorkflowGraph:
    """The graph for the given tables: name to (table id, schema version), for each spec table."""
    entry = _node(
        "entry",
        "trigger.schedule",
        {
            "schedule_kind": "cron",
            "interval_seconds": None,
            "cron_expression": SCHEDULE_CRON,
            "input": {},
        },
    )
    snapshot = _node("snapshot", "bee.read_pointer", _pin(*tables[SYNC_TABLE]))
    collected = _node("collect", "bee.collect")
    intake = _node("intake", "bee.intake", {})
    current = _node("current", "bee.read_pointer", _pin(*tables[SYNC_TABLE]))
    promote = _node("promote", "bee.promote", {})
    writers = {
        name: _node(
            f"write:{name}",
            "bee.write_table",
            {**_pin(*tables[name]), "spec_table": name},
        )
        for name in DATA_TABLES
    }
    pointer = _node("pointer", "bee.write_pointer", _pin(*tables[SYNC_TABLE]))
    out = _node("output", "core.output")
    collecting = (collected,) if collect else ()
    chain = (
        entry,
        snapshot,
        *collecting,
        intake,
        current,
        promote,
        *writers.values(),
        pointer,
        out,
    )
    edges = tuple(
        Edge(
            id=_id(f"edge:{a.id}->{b.id}"),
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
        bind(snapshot, "after", LiteralValue(value="schedule")),
        bind(
            intake,
            "payload_ref",
            ref(collected, "payload_ref") if collect else LiteralValue(value=LATEST_PAYLOAD_REF),
        ),
        bind(intake, "checked_at", ref(entry, "fired_at")),
        bind(current, "after", ref(intake, "revision")),
        bind(promote, "intake", ref(intake)),
        # The snapshot is what the run was planned against; the current read is what it finds
        # just before promoting. A difference refuses the promotion and writes nothing.
        bind(promote, "planned_against", ref(snapshot, "revision")),
        bind(promote, "active_revision", ref(current, "revision")),
        bind(promote, "now", ref(entry, "fired_at")),
    ]
    for name, node in writers.items():
        bindings += [
            bind(node, "plan_status", ref(promote, "status")),
            bind(node, "stage_ref", ref(intake, "stage_refs", name)),
            bind(node, "revision", ref(intake, "revision")),
            bind(node, "checked_at", ref(entry, "fired_at")),
        ]
    bindings += [
        bind(pointer, "plan_status", ref(promote, "status")),
        bind(pointer, "planned_against", ref(snapshot, "revision")),
        bind(pointer, "intake", ref(intake)),
        bind(pointer, "now", ref(entry, "fired_at")),
        bind(out, "structured", ref(pointer)),
    ]
    return WorkflowGraph(entry_node_id=entry.id, nodes=chain, edges=edges, bindings=tuple(bindings))


def export_graph() -> WorkflowGraph:
    """The exportable form: every table pinned to nil, to be replaced at install."""
    tables = dict.fromkeys((*DATA_TABLES, SYNC_TABLE), (NIL, 1))
    return build_graph(tables)
