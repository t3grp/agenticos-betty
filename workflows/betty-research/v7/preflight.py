"""Install preflight for the v7 research workflows (#222). Stdlib only; reads files, never the network.

Inputs (produced by the operator, not by this script):
- --snapshot: a saved table-list response, {"items": [{"id", "name", "visibility", "columns": [...]}]}
- --recipients: a JSON list of member UUIDs to notify

It resolves each research table to its runtime UUID by exact name, and refuses when a table is
missing, duplicated, not team-visible, or its live columns differ from binding-manifest.json (missing,
extra, wrong type or wrong options). It refuses zero or malformed recipients. The held-name file,
the held-singapore file and the source-host list are server prerequisites: only whether they are set
is reported, never their values. Prints JSON; exit 0 only when every check passes.
"""

import argparse
import json
import os
import pathlib
import sys
import uuid

HERE = pathlib.Path(__file__).resolve().parent
MANIFEST = HERE / "binding-manifest.json"
PREREQ_ENV = ("BETTY_HELD_NAMES_FILE", "BETTY_HELD_SINGAPORE_ROWS_FILE", "BETTY_RESEARCH_SOURCE_HOSTS")


def _columns_key(columns: list[dict]) -> tuple[list[tuple], int]:
    keys = [(c["label"], c["type"], tuple(sorted(c.get("options") or []))) for c in columns]
    return sorted(keys), len(keys)


def _check_table(slot: str, spec: dict, live_items: list[dict], refusals: list[str]) -> str | None:
    named = [t for t in live_items if t.get("name") == spec["name"]]
    if not named:
        refusals.append(f"{slot}: no table named {spec['name']!r}")
        return None
    if len(named) > 1:
        refusals.append(f"{slot}: {len(named)} tables share the name; refuse to choose")
        return None
    table = named[0]
    if table.get("visibility") != "team":
        refusals.append(f"{slot}: visibility is not team")
    live = [c for c in table.get("columns") or [] if not c.get("archived")]
    live_labels = [c.get("label") for c in live]
    if len(set(live_labels)) != len(live_labels):
        refusals.append(f"{slot}: duplicate live column labels")
    actual, actual_n = _columns_key([{
        "label": c.get("label"), "type": c.get("type"),
        "options": [o.get("label") for o in c.get("options") or []],
    } for c in live])
    expected, expected_n = _columns_key([{
        "label": c["label"], "type": c["type"], "options": c["options"]} for c in spec["columns"]])
    if actual != expected or actual_n != expected_n:
        refusals.append(f"{slot}: live columns differ from the manifest (missing, extra, type or options)")
    return str(table["id"])


def _check_recipients(path: str, refusals: list[str]) -> list[str]:
    try:
        raw = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        refusals.append("recipients: file missing or not JSON")
        return []
    if not isinstance(raw, list) or not raw:
        refusals.append("recipients: zero recipients; refuse (notification needs at least one)")
        return []
    ids: list[str] = []
    for item in raw:
        try:
            value = str(uuid.UUID(str(item)))
        except ValueError:
            refusals.append("recipients: a value is not a UUID")
            continue
        if value == "00000000-0000-0000-0000-000000000000":
            refusals.append("recipients: all-zero placeholder present")
        ids.append(value)
    if len(set(ids)) != len(ids):
        refusals.append("recipients: duplicate member IDs")
    if len(ids) > 50:
        refusals.append("recipients: more than 50 (the notification limit)")
    return ids


def run(snapshot: pathlib.Path, recipients: pathlib.Path) -> dict:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    refusals: list[str] = []
    try:
        live_items = json.loads(snapshot.read_text(encoding="utf-8")).get("items") or []
    except (OSError, json.JSONDecodeError):
        return {"ok": False, "refusals": ["snapshot missing or not JSON"], "slots": {}, "prerequisites": {}}
    slots: dict[str, str] = {}
    for slot, spec in manifest["tables"].items():
        table_id = _check_table(slot, spec, live_items, refusals)
        if table_id is not None:
            slots[f"{slot}_table_id"] = table_id
    member_ids = _check_recipients(str(recipients), refusals)
    if member_ids:
        slots["recipient_member_ids"] = member_ids
    prerequisites = {}
    for name in PREREQ_ENV:
        value = os.environ.get(name, "")
        prerequisites[name] = "set" if value else "missing"
        if not value:
            refusals.append(f"prerequisite {name} is not set on the server")
    return {"ok": not refusals, "refusals": refusals, "slots": slots if not refusals else {},
            "prerequisites": prerequisites}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--snapshot", required=True, type=pathlib.Path)
    parser.add_argument("--recipients", required=True, type=pathlib.Path)
    args = parser.parse_args(argv)
    result = run(args.snapshot, args.recipients)
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
