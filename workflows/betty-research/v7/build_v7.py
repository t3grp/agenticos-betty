"""Build four portable Betty research workflow drafts; this script never imports or activates."""

import json
import pathlib
import sys
import uuid

OUT = pathlib.Path(__file__).resolve().parent
OBS_TABLE = "Betty · research_observations"
FIND_TABLE = "Betty · research_findings"
BRIEF_TABLE = "Betty · research_briefs"
PUBLISH = "betty.research.publish"
GATE = "betty.research.review_gate"


def ident(slug: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"betty-research-v7/{slug}"))


class GraphBuilder:
    """Emit portable shape directly, with every stripped resource listed as unresolved."""

    def __init__(self, slug: str) -> None:
        self.slug = slug
        self.nodes: list[dict] = []
        self.edges: list[dict] = []
        self.bindings: list[dict] = []
        self.unresolved: list[dict] = []
        self.entry: str | None = None

    def node(
        self,
        label: str,
        definition: str,
        config: dict | None = None,
        *,
        scope: str | None = None,
        resources: tuple[tuple[str, str], ...] = (),
        notes: str | None = None,
    ) -> str:
        node_id = ident(f"node/{self.slug}/{label}")
        node = {
            "id": node_id,
            "definition_id": definition,
            "definition_version": 1,
            "config": config or {},
            "policy": None,
            "layout": {"x": float(len(self.nodes) * 220), "y": 0.0},
            "label": label,
            "notes": notes,
            "disabled": False,
            "pinned_output": None,
            "quick_log": None,
        }
        if scope is not None:
            node["scope_id"] = scope
        self.nodes.append(node)
        if self.entry is None:
            self.entry = node_id
        for field, kind in resources:
            self.unresolved.append(
                {"node_id": node_id, "step": label, "field": field, "kind": kind}
            )
        return node_id

    def edge(self, source: str, target: str, port: str = "out") -> None:
        self.edges.append(
            {
                "id": ident(f"edge/{self.slug}/{source}/{target}/{port}"),
                "source_node_id": source,
                "source_port": port,
                "target_node_id": target,
                "target_port": "in",
            }
        )

    def bind(self, target: str, field: str, source: str, *path: str) -> None:
        self.bindings.append(
            {
                "target_node_id": target,
                "target_field": field,
                "source": {
                    "kind": "node_output",
                    "node_id": source,
                    "port": "out",
                    "field_path": list(path),
                },
            }
        )

    def prompt(self, target: str, source: str, instructions: str) -> None:
        self.bindings.append(
            {
                "target_node_id": target,
                "target_field": "prompt",
                "source": {
                    "kind": "template",
                    "parts": [
                        instructions,
                        {
                            "kind": "node_output",
                            "node_id": source,
                            "port": "out",
                            "field_path": ["rows"],
                        },
                    ],
                },
            }
        )

    def graph(self) -> dict:
        assert self.entry is not None
        return {
            "entry_node_id": self.entry,
            "nodes": self.nodes,
            "edges": self.edges,
            "bindings": self.bindings,
            "scopes": [],
            "notes": [],
        }


REVIEW_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "approved": {"type": "boolean"},
        "reviewed_finding_ids": {
            "type": "array",
            "items": {
                "type": "string",
                "pattern": "^(?:[0-9a-f]{32,64}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$",
            },
            "uniqueItems": True,
        },
        "decision_note": {"type": "string", "maxLength": 500},
    },
    "required": ["approved", "reviewed_finding_ids", "decision_note"],
}


def schedule(g: GraphBuilder, time: str) -> str:
    hour, minute = time.split(":")
    return g.node(
        "Proposed daily schedule",
        "trigger.schedule",
        {
            "schedule_kind": "cron",
            "cron_expression": f"{int(minute)} {int(hour)} * * *",
            "input": {},
        },
    )


def publisher(g: GraphBuilder, label: str, mode: str) -> str:
    brief_note = (
        " For briefs, derive the coverage summary from validated observation rows cited by each "
        "accepted finding; require a consistent metric/country pair per finding, keep figures "
        "and periods in cited findings, and pass the summary through the guard."
        if mode == "briefs"
        else ""
    )
    return g.node(
        label,
        PUBLISH,
        {"mode": mode},
        notes=(
            f"Resolve `table` to {OBS_TABLE}; resolve `findings_table` to {FIND_TABLE}. "
            f"Exact team schemas only.{brief_note}"
        ),
        resources=(("table", "table"), ("findings_table", "table")),
    )


def review_agent(g: GraphBuilder, label: str, role: str) -> str:
    return g.node(
        label,
        "agent.run",
        {"structured_output_schema": REVIEW_SCHEMA},
        resources=(("agent", "agent"),),
    )


def review(
    g: GraphBuilder,
    findings: str,
    agent: str,
    role: str,
    *,
    after: tuple[str, str] | None = None,
) -> tuple[str, str, str]:
    source, port = after or (findings, "out")
    g.edge(source, agent, port)
    g.prompt(
        agent,
        findings,
        (
            f"Act only as the {role.replace('_', ' ')} for these current server-guarded finding rows. "
            "Review every publishable finding. Return approved=true only if each finding is "
            "acceptable; include every publishable row_id exactly once, including rejected IDs. "
            "Do not invent evidence or rewrite figures. Input rows follow as JSON:\n"
        ),
    )
    gate = g.node(f"Require complete {role.replace('_', ' ')} review", GATE, {"reviewer": role})
    g.edge(agent, gate)
    g.bind(gate, "findings", findings, "rows")
    g.bind(gate, "reviewed_finding_ids", agent, "structured", "reviewed_finding_ids")
    g.bind(gate, "approved", agent, "structured", "approved")
    decision = g.node(
        f"{role.replace('_', ' ').title()} approved?",
        "logic.if",
        {"condition": "value.approved == `true`"},
    )
    g.edge(gate, decision)
    g.bind(decision, "value", gate)
    return agent, gate, decision


def withheld_output(g: GraphBuilder, branch: str, gate: str, label: str) -> str:
    output = g.node(label, "core.output", {})
    g.edge(branch, output, "false")
    g.bind(output, "structured", gate)
    return output


def write_rows(
    g: GraphBuilder, publisher_node: str, destination: str, *, notify: bool = False
) -> None:
    loop = g.node("For each guarded row", "control.foreach", {"item_error_policy": "stop"})
    item = g.node("Guarded row", "loop.item", {}, scope=loop)
    writer = g.node(
        "Write guarded row",
        "table.record.upsert",
        {},
        scope=loop,
        resources=(("table", "table"),),
        notes=f"Resolve `table` to {destination}; exact team schema only.",
    )
    g.edge(publisher_node, loop)
    g.bind(loop, "items", publisher_node, "rows")
    g.edge(item, writer)
    g.bind(writer, "external_id", item, "item", "row_id")
    g.bind(writer, "values", item, "item")
    previous = writer
    if notify:
        notification = g.node(
            "Notify permitted members",
            "notification.send",
            {"recipients": [], "subject": "Daily research brief"},
            scope=loop,
            resources=(("recipients.0", "member"),),
            notes=(
                "Resolve only members approved to view the brief; notification preferences "
                "still apply."
            ),
        )
        g.edge(writer, notification)
        g.bind(notification, "message", item, "item", "summary")
        previous = notification
    yield_node = g.node("Yield guarded row", "loop.yield", {}, scope=loop)
    g.edge(previous, yield_node)
    done = g.node("Done", "core.output", {})
    g.edge(loop, done, "done")


def build_analyst() -> tuple[dict, list[dict]]:
    g = GraphBuilder("analyst")
    tick = schedule(g, "05:30")
    analysis = publisher(g, "Corroborate and privacy-guard findings", "findings")
    g.edge(tick, analysis)
    write_rows(g, analysis, FIND_TABLE)
    return g.graph(), g.unresolved


def build_reviewer(slug: str, role: str, time: str) -> tuple[dict, list[dict]]:
    g = GraphBuilder(slug)
    tick = schedule(g, time)
    findings = publisher(g, "Recompute current guarded findings", "findings")
    g.edge(tick, findings)
    agent = review_agent(g, f"{role.replace('_', ' ').title()} review", role)
    _, gate, decision = review(g, findings, agent, role)
    approved = g.node("Return review decision", "core.output", {})
    g.edge(decision, approved, "true")
    g.bind(approved, "structured", gate)
    withheld_output(g, decision, gate, "Return held review decision")
    return g.graph(), g.unresolved


def build_brief_writer() -> tuple[dict, list[dict]]:
    g = GraphBuilder("brief-writer")
    tick = schedule(g, "07:00")
    findings = publisher(g, "Recompute current guarded findings", "findings")
    g.edge(tick, findings)
    checker = review_agent(g, "Cross-check current findings", "cross_checker")
    _, checker_gate, checker_if = review(g, findings, checker, "cross_checker")
    privacy = review_agent(g, "Review privacy of current findings", "privacy_reviewer")
    _, privacy_gate, privacy_if = review(
        g, findings, privacy, "privacy_reviewer", after=(checker_if, "true")
    )
    briefs = publisher(g, "Recompute and guard brief", "briefs")
    g.bind(briefs, "review_fingerprint", findings, "review_fingerprint")
    g.edge(privacy_if, briefs, "true")
    write_rows(g, briefs, BRIEF_TABLE, notify=True)
    withheld_output(g, checker_if, checker_gate, "Withhold brief after cross-check")
    withheld_output(g, privacy_if, privacy_gate, "Withhold brief after privacy review")
    return g.graph(), g.unresolved


def workflow(
    name: str, description: str, cadence: str, graph: dict, unresolved: list[dict]
) -> dict:
    return {
        "format": "agenticos.workflow",
        "format_version": 1,
        "name": f"betty-research-{name}",
        "description": (
            f"{description} Proposed {cadence} SGT schedule; this file does not create "
            "or activate it."
        ),
        "tags": ["betty", "research", "draft"],
        "settings": {"timezone": "Asia/Singapore", "keep_succeeded_runs": True},
        "graph": graph,
        "unresolved": unresolved,
    }


def build() -> dict[str, dict]:
    analyst, analyst_pins = build_analyst()
    checker, checker_pins = build_reviewer("cross-checker", "cross_checker", "06:00")
    privacy, privacy_pins = build_reviewer("privacy-reviewer", "privacy_reviewer", "06:30")
    brief, brief_pins = build_brief_writer()
    return {
        "analyst": workflow(
            "analyst",
            "Daily deterministic corroboration and privacy-guarded finding drafts.",
            "05:30",
            analyst,
            analyst_pins,
        ),
        "cross-checker": workflow(
            "cross-checker",
            "Review every current, guarded finding and return a complete, fail-closed "
            "review decision.",
            "06:00",
            checker,
            checker_pins,
        ),
        "privacy-reviewer": workflow(
            "privacy-reviewer",
            "Review every current, guarded finding for privacy before a brief can pass.",
            "06:30",
            privacy,
            privacy_pins,
        ),
        "brief-writer": workflow(
            "brief-writer",
            "Require complete cross-check and privacy reviews, then publish only if the "
            "recomputed findings still match the reviewed snapshot.",
            "07:00",
            brief,
            brief_pins,
        ),
    }


if __name__ == "__main__":
    for slug, doc in build().items():
        path = OUT / f"{slug}.v7.workflow.json"
        path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        sys.stdout.write(
            f"wrote {path.name}: {len(doc['graph']['nodes'])} nodes, "
            f"{len(doc['unresolved'])} unresolved pins\n"
        )
