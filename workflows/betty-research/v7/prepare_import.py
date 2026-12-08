"""Offline-only validation and import plan for the v7 Betty workflow drafts.

This command reads local JSON and never calls the workflow import API, resolves a
resource, publishes a version, or creates/activates a schedule.
"""

import argparse
import json
import pathlib
import re
import sys
import uuid

HERE = pathlib.Path(__file__).resolve().parent
EXPECTED = {
    "analyst": ("betty-research-analyst", "30 5 * * *"),
    "cross-checker": ("betty-research-cross-checker", "0 6 * * *"),
    "privacy-reviewer": ("betty-research-privacy-reviewer", "30 6 * * *"),
    "brief-writer": ("betty-research-brief-writer", "0 7 * * *"),
}
ZERO_UUID = "00000000-0000-0000-0000-000000000000"
SLOT = re.compile(r"\{\{slot:[^}]+\}\}")


def _ancestors(graph: dict, node_id: str) -> set[str]:
    parents: dict[str, set[str]] = {}
    for edge in graph.get("edges", []):
        parents.setdefault(edge["target_node_id"], set()).add(edge["source_node_id"])
    for node in graph.get("nodes", []):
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


def _read(name: str, root: pathlib.Path, problems: list[str]) -> dict | None:
    path = root / f"{name}.v7.workflow.json"
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        problems.append(f"{name}: draft file missing or invalid JSON")
        return None
    expected_name, expected_cron = EXPECTED[name]
    if doc.get("format") != "agenticos.workflow" or doc.get("format_version") != 1:
        problems.append(f"{name}: unsupported portable workflow format")
    if doc.get("name") != expected_name:
        problems.append(f"{name}: workflow name differs from the package contract")
    if doc.get("settings", {}).get("timezone") != "Asia/Singapore":
        problems.append(f"{name}: timezone is not Asia/Singapore")
    triggers = [
        node
        for node in doc.get("graph", {}).get("nodes", [])
        if node.get("definition_id") == "trigger.schedule"
    ]
    if len(triggers) != 1 or triggers[0].get("config", {}).get("cron_expression") != expected_cron:
        problems.append(f"{name}: proposed daily schedule differs from the package contract")
    if "status" in doc:
        problems.append(f"{name}: portable export must not carry a status field")
    graph_text = json.dumps(doc.get("graph"), ensure_ascii=False)
    if SLOT.search(graph_text) or ZERO_UUID in graph_text:
        problems.append(f"{name}: deployment placeholder or zero UUID remains in the graph")
    for pin in doc.get("unresolved", []):
        try:
            uuid.UUID(pin["node_id"])
        except (ValueError, KeyError, TypeError):
            problems.append(f"{name}: unresolved pin has no valid node ID")
            continue
        node_ids = {node.get("id") for node in doc.get("graph", {}).get("nodes", [])}
        if pin["node_id"] not in node_ids or not pin.get("step") or not pin.get("field"):
            problems.append(f"{name}: unresolved pin does not identify a step and field")
        if pin.get("kind") not in {"table", "agent", "member", "secret", "sandbox_connection"}:
            problems.append(f"{name}: unresolved pin has an unknown resource kind")
    graph = doc.get("graph") or {}
    publishers = {
        node["id"]
        for node in graph.get("nodes", [])
        if node.get("definition_id") == "betty.research.publish"
    }
    for node in graph.get("nodes", []):
        if (
            node.get("definition_id") in {"table.record.upsert", "notification.send"}
            and not (_ancestors(graph, node["id"]) & publishers)
        ):
            problems.append(
                f"{name}: {node.get('label', 'write')} is not downstream "
                "of the server publisher"
            )
    if name == "brief-writer":
        gates = [
            node
            for node in graph.get("nodes", [])
            if node.get("definition_id") == "betty.research.review_gate"
        ]
        brief_writes = [
            node
            for node in graph.get("nodes", [])
            if node.get("definition_id") == "betty.research.publish"
            and node.get("config", {}).get("mode") == "briefs"
        ]
        all_gates_precede_briefs = (
            len(gates) == 2
            and len(brief_writes) == 1
            and {node["id"] for node in gates}
            <= _ancestors(graph, brief_writes[0]["id"])
        )
        if not all_gates_precede_briefs:
            problems.append(
                "brief-writer: both review gates must precede guarded brief recomputation"
            )
    return doc


def prepare(root: pathlib.Path = HERE) -> dict:
    problems: list[str] = []
    expected_files = {f"{name}.v7.workflow.json" for name in EXPECTED}
    actual_files = {path.name for path in root.glob("*.v7.workflow.json")}
    if actual_files != expected_files:
        problems.append("package must contain exactly the four named workflow draft files")
    docs: dict[str, dict] = {}
    for name in EXPECTED:
        doc = _read(name, root, problems)
        if doc is not None:
            docs[name] = doc
    if set(docs) != set(EXPECTED):
        problems.append("package must contain exactly the four named workflow drafts")
    unresolved = [
        {"workflow": name, **pin}
        for name, doc in docs.items()
        for pin in doc.get("unresolved", [])
    ]
    return {
        "package_valid": not problems,
        "problems": problems,
        "workflow_count": len(docs),
        "unresolved_count": len(unresolved),
        "unresolved": unresolved,
        "draft_import_performed": False,
        "schedule_created_or_activated": False,
        "activation_ready": False,
        "activation_blockers": [
            "Resolve each table, agent-version, and member resource in the target organization.",
            "Obtain the #40 token/data and #100 access-scope approvals; keep "
            "held-name and source-host prerequisites server-side.",
            "Confirm model/provider, spending limits, and notification recipients with "
            "the authorized decision owner.",
            "Only a later separately approved publish may create the proposed daily "
            "schedules.",
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--package", type=pathlib.Path, default=HERE)
    parser.add_argument(
        "--output", type=pathlib.Path, help="write the offline plan to this local path"
    )
    args = parser.parse_args(argv)
    result = prepare(args.package)
    rendered = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.output is not None:
        args.output.write_text(rendered, encoding="utf-8")
    sys.stdout.write(rendered)
    return 0 if result["package_valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
