"""The BEE research chain graph: one definition, used by the export and the installer.

Run input: a staged payload ref, never the payload. Staged chain: core.input,
research.intake, research.guard, research.analyse (analyst model), research.cross_check
(cross-checker model), research.privacy_review, research.brief. Each step takes the
previous step's status and a staged ref, and gates on it. Time comes from the server:
the caller supplies no clock.

With publication pins (the installer and the export always supply them) the chain does
not end at the staged brief. A refused brief ends the run held, with nothing written.
Otherwise betty.research.publish recomputes the guarded findings from the observations
table -- graph rows are never trusted, and the privacy guard inside it enforces the
n>=5 floor -- the reviewer named at install approves or rejects that exact snapshot in
the approvals queue, and betty.research.review_gate then requires the approved set to
be exactly the verified, privacy-passing, valued findings. Only past both gates are
findings written to the findings table, the brief recomputed against the reviewed
fingerprint and written to the briefs table, and the reviewer notified. A rejection,
an expiry, or a gate refusal ends the run held: no table write and no notification is
reachable from those branches.

The analyst and the cross-checker run on two different model profiles. The graph
refuses to build with the same profile for both, so a checker can never be the
analyst's own model. The export carries placeholder profile, table and reviewer ids;
the installer supplies the organization's. Without publication pins the graph is the
staged chain alone and writes nothing anywhere.
"""

import uuid
from collections.abc import Mapping
from itertools import pairwise
from typing import Any

from app.workflows.contracts.io import (
    Binding,
    LiteralValue,
    NodeOutputRef,
    TableIORef,
    TemplateValue,
)
from app.workflows.graph.model import Edge, NodeInstance, NodePosition, WorkflowGraph

SLUG = "betty-research-chain"
NAME = "Betty research chain"
PLACEHOLDER_ANALYST = uuid.UUID(int=1)
PLACEHOLDER_CHECKER = uuid.UUID(int=2)
PLACEHOLDER_REVIEWER = uuid.UUID(int=3)
RESEARCH_TABLES = ("observations", "findings", "briefs")
# The review gate's publishable set, stated once for the data.map projection that feeds
# it. The gate recomputes the same set from the publisher rows and refuses on any
# difference, so this projection can only ever fail closed.
_PUBLISHABLE_IDS = (
    "source[?status=='verified' && check_status=='verified' "
    "&& privacy_status=='pass' && figure_status=='value'].row_id"
)


class SameModelProfileError(ValueError):
    """The analyst and the cross-checker were given the same model profile."""


class PublicationPinsError(ValueError):
    """Publication needs every research table and the reviewer, or none of them."""


def _node(
    definition_id: str,
    config: dict[str, Any] | None = None,
    *,
    label: str | None = None,
    scope_id: uuid.UUID | None = None,
) -> NodeInstance:
    return NodeInstance(
        id=uuid.uuid4(),
        definition_id=definition_id,
        definition_version=1,
        config=config or {},
        layout=NodePosition(x=0, y=0),
        label=label,
        scope_id=scope_id,
    )


def _pin(table_id: uuid.UUID, schema_version: int) -> dict[str, Any]:
    return {
        "table": TableIORef(table_id=table_id, schema_version=schema_version).model_dump(
            mode="json"
        )
    }


def build_graph(
    *,
    analyst_profile_id: uuid.UUID,
    checker_profile_id: uuid.UUID,
    tables: Mapping[str, tuple[uuid.UUID, int]] | None = None,
    reviewer_user_id: uuid.UUID | None = None,
) -> WorkflowGraph:
    """The research chain for two distinct model profiles: the analyst's and the cross-checker's.

    `tables` pins the observations, findings and briefs tables and `reviewer_user_id`
    names the member who approves publication and is notified; together they append
    the review-gate and publish tail. Supplying only one of them, or a table set
    missing a research table, refuses.
    """
    if analyst_profile_id == checker_profile_id:
        raise SameModelProfileError("The cross-checker must use a different model than the analyst")
    if (tables is None) != (reviewer_user_id is None):
        raise PublicationPinsError(
            "Publication needs the research tables and the reviewer together"
        )
    if tables is not None and set(tables) != set(RESEARCH_TABLES):
        raise PublicationPinsError(f"Publication tables must be exactly {RESEARCH_TABLES}")

    entry = _node("core.input")
    intake = _node("research.intake")
    guard = _node("research.guard")
    analyse = _node("research.analyse", {"model_profile_id": str(analyst_profile_id)})
    cross = _node("research.cross_check", {"model_profile_id": str(checker_profile_id)})
    privacy = _node("research.privacy_review")
    brief = _node("research.brief")
    staged = (entry, intake, guard, analyse, cross, privacy, brief)

    def ref(node: NodeInstance, *path: str, port: str = "out") -> NodeOutputRef:
        return NodeOutputRef(node_id=node.id, port=port, field_path=path)

    def bind(target: NodeInstance, field: str, source: Any) -> Binding:
        return Binding(target_node_id=target.id, target_field=field, source=source)

    def edge(source: NodeInstance, target: NodeInstance, port: str = "out") -> Edge:
        return Edge(
            id=uuid.uuid4(),
            source_node_id=source.id,
            source_port=port,
            target_node_id=target.id,
            target_port="in",
        )

    edges: list[Edge] = [edge(a, b) for a, b in pairwise(staged)]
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
    ]

    if tables is None or reviewer_user_id is None:
        out = _node("core.output")
        edges.append(edge(brief, out))
        bindings.append(bind(out, "structured", ref(brief)))
        return WorkflowGraph(
            entry_node_id=entry.id,
            nodes=(*staged, out),
            edges=tuple(edges),
            bindings=tuple(bindings),
        )

    def publisher(label: str, mode: str) -> NodeInstance:
        return _node(
            "betty.research.publish",
            {
                "mode": mode,
                **_pin(*tables["observations"]),
                "findings_table": TableIORef(
                    table_id=tables["findings"][0], schema_version=tables["findings"][1]
                ).model_dump(mode="json"),
            },
            label=label,
        )

    def write_loop(
        label: str,
        publisher_node: NodeInstance,
        destination: str,
        *,
        entered_from: tuple[NodeInstance, str],
        notify: bool = False,
    ) -> tuple[NodeInstance, tuple[NodeInstance, ...]]:
        """Upsert every guarded row the publisher returned, revocations first as it ordered them.

        Control enters from `entered_from`, never straight from the publisher: the
        findings loop must wait for the reviewer and the gate, so a publisher edge
        into it would OR-join past a rejection and write anyway.
        """
        loop = _node(
            "control.foreach", {"item_error_policy": "stop"}, label=f"For each {label} row"
        )
        item = _node("loop.item", label=f"{label} row", scope_id=loop.id)
        writer = _node(
            "table.record.upsert",
            _pin(*tables[destination]),
            label=f"Write {label} row",
            scope_id=loop.id,
        )
        body: list[NodeInstance] = [item, writer]
        edges.append(edge(entered_from[0], loop, entered_from[1]))
        bindings.append(bind(loop, "items", ref(publisher_node, "rows")))
        edges.append(edge(item, writer))
        bindings.append(bind(writer, "external_id", ref(item, "item", "row_id")))
        bindings.append(bind(writer, "values", ref(item, "item")))
        previous = writer
        if notify:
            notification = _node(
                "notification.send",
                {"recipients": [str(reviewer_user_id)], "subject": "Daily research brief"},
                label="Notify reviewer of published brief",
                scope_id=loop.id,
            )
            body.append(notification)
            edges.append(edge(writer, notification))
            bindings.append(bind(notification, "message", ref(item, "item", "summary")))
            previous = notification
        yield_node = _node("loop.yield", label=f"Yield {label} row", scope_id=loop.id)
        body.append(yield_node)
        edges.append(edge(previous, yield_node))
        return loop, tuple(body)

    brief_ok = _node(
        "logic.if", {"condition": "value.status == 'ok'"}, label="Staged brief released?"
    )
    held_brief = _node("core.output", label="Hold refused brief")
    publish_findings = publisher("Recompute guarded findings", "findings")
    reviewed_ids = _node(
        "data.map",
        {
            "mappings": [
                {
                    "target_field": "reviewed_finding_ids",
                    "source_path": _PUBLISHABLE_IDS,
                    "coerce_to": "json",
                    "default": [],
                }
            ]
        },
        label="List publishable finding ids",
    )
    approval = _node(
        "human.approval",
        {
            "title": "Approve research publication",
            "approvers": [str(reviewer_user_id)],
            "timeout_hours": 72,
        },
        label="Reviewer approves publication",
    )
    held_review = _node("core.output", label="Hold rejected publication")
    gate = _node(
        "betty.research.review_gate",
        {"reviewer": "privacy_reviewer"},
        label="Require complete review",
    )
    gate_ok = _node(
        "logic.if", {"condition": "value.approved == `true`"}, label="Review gate passed?"
    )
    held_gate = _node("core.output", label="Hold publication at review gate")
    findings_loop, findings_body = write_loop(
        "finding", publish_findings, "findings", entered_from=(gate_ok, "true")
    )
    publish_briefs = publisher("Recompute guarded brief", "briefs")
    briefs_loop, briefs_body = write_loop(
        "brief", publish_briefs, "briefs", entered_from=(publish_briefs, "out"), notify=True
    )
    published = _node("core.output", label="Published research brief")

    edges += [
        edge(brief, brief_ok),
        edge(brief_ok, held_brief, "false"),
        edge(brief_ok, publish_findings, "true"),
        edge(publish_findings, reviewed_ids),
        edge(reviewed_ids, approval),
        edge(approval, held_review, "rejected"),
        edge(approval, gate, "approved"),
        edge(gate, gate_ok),
        edge(gate_ok, held_gate, "false"),
        edge(findings_loop, publish_briefs, "done"),
        edge(briefs_loop, published, "done"),
    ]
    bindings += [
        bind(brief_ok, "value", ref(brief)),
        bind(held_brief, "structured", ref(brief)),
        bind(reviewed_ids, "source", ref(publish_findings, "rows")),
        bind(
            approval,
            "details",
            TemplateValue(
                parts=(
                    "Approve publication of the guarded research findings and brief. "
                    "Reviewed snapshot fingerprint: ",
                    ref(publish_findings, "review_fingerprint"),
                    ". Staged brief counts: ",
                    ref(brief, "counts"),
                    ". Rejecting, or letting this expire, publishes nothing.",
                )
            ),
        ),
        bind(held_review, "structured", ref(approval, port="rejected")),
        bind(gate, "findings", ref(publish_findings, "rows")),
        bind(gate, "reviewed_finding_ids", ref(reviewed_ids, "values", "reviewed_finding_ids")),
        # Only the approved port reaches the gate, so the decision it checks is the
        # reviewer's approval; a rejection or expiry leaves by the held branch above.
        bind(gate, "approved", LiteralValue(value=True)),
        bind(gate_ok, "value", ref(gate)),
        bind(held_gate, "structured", ref(gate)),
        bind(publish_briefs, "review_fingerprint", ref(publish_findings, "review_fingerprint")),
        bind(published, "structured", ref(publish_briefs)),
    ]
    nodes = (
        *staged,
        brief_ok,
        held_brief,
        publish_findings,
        reviewed_ids,
        approval,
        held_review,
        gate,
        gate_ok,
        held_gate,
        findings_loop,
        *findings_body,
        publish_briefs,
        briefs_loop,
        *briefs_body,
        published,
    )
    return WorkflowGraph(
        entry_node_id=entry.id, nodes=nodes, edges=tuple(edges), bindings=tuple(bindings)
    )


def export_graph() -> WorkflowGraph:
    """The exportable form, with placeholder pins; the installer replaces them."""
    tables = dict.fromkeys(RESEARCH_TABLES, (uuid.UUID(int=0), 1))
    return build_graph(
        analyst_profile_id=PLACEHOLDER_ANALYST,
        checker_profile_id=PLACEHOLDER_CHECKER,
        tables=tables,
        reviewer_user_id=PLACEHOLDER_REVIEWER,
    )
