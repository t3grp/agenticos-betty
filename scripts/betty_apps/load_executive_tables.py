#!/usr/bin/env python3
"""Load the Executive page's scope table into AgenticOS Tables, refusing anything over 1000 rows.

Wraps scripts/betty/import_dashboard_tables.py with executive_tables.yaml (one keyed table, dashboard_workforce_
scope_rollup). Pass exactly one of:
  --dry-run  preflight the destination, read the source and report the plan; no write
  --write    preflight, then upsert the scope table (needs BETTYOS_API_URL and BETTYOS_TOKEN)

Preflight runs first, in both modes, and reads only. It checks every table executive_bindings.json reads:
it exists (this loader never creates a table), it is org-visible, it holds at most 1000 records, and it has every
column label the bindings name. Any failure exits 1 before the importer runs.

The importer exits 0 when it skips a table for size, so this wrapper checks its output too.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path
from types import ModuleType
from typing import Any

CEILING = 1000
PREFIX = "Betty · "
HERE = Path(__file__).resolve().parent
YAML = HERE / "executive_tables.yaml"
BINDINGS = HERE / "executive_bindings.json"
IMPORTER = HERE.parent / "betty" / "import_dashboard_tables.py"
TABLE = "dashboard_workforce_scope_rollup"
SOURCE_LINE = re.compile(r"^(\S+): (?:query )?source=(\d+)", re.MULTILINE)
SUMMARY_LINE = re.compile(r"Tables: \d+ started, (\d+) skipped\.")
ROWS_LINE = re.compile(r"Rows: source=(\d+) .*unaccounted=(\d+);")


def load_importer() -> ModuleType:
    """The importer's own HTTP client (Api, ApiError), reused rather than copied."""
    spec = importlib.util.spec_from_file_location("import_dashboard_tables", IMPORTER)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {IMPORTER}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses looks its module up here
    spec.loader.exec_module(module)
    return module


def required_labels(bindings: dict[str, Any]) -> dict[str, set[str]]:
    """Table name (without prefix) -> every column label the bindings read: fields, filter columns, sort."""
    needed: dict[str, set[str]] = {}
    for binding in bindings["bindings"].values():
        table = binding["table"].removeprefix(PREFIX)
        labels = set(binding["fields"].values())
        labels |= {item["column"] for item in binding.get("filters", [])}
        if "sort" in binding:
            labels.add(binding["sort"]["by"])
        needed.setdefault(table, set()).update(labels)
    return needed


def preflight(api: Any, needed: dict[str, set[str]]) -> list[str]:
    """Read-only checks of each destination table; an empty list means every table is usable."""
    found: list[str] = []
    for table, labels in needed.items():
        label = PREFIX + table
        listed = api.call(
            "GET", "/tables?" + urllib.parse.urlencode({"q": label, "limit": 100})
        )
        match = next(
            (
                t
                for t in listed["items"]
                if t["name"] == label and not t.get("archived_at")
            ),
            None,
        )
        if match is None:
            found.append(
                f"{label}: not in AgenticOS Tables. Run the full importer first; this loader creates no tables."
            )
            continue
        if match["visibility"] != "org":
            found.append(f"{label}: visibility is {match['visibility']}, must be org.")
        if match["record_count"] > CEILING:
            found.append(
                f"{label}: holds {match['record_count']} records, over the {CEILING}-row ceiling."
            )
        detail = api.call("GET", f"/tables/{match['id']}")
        live = {c["label"] for c in detail["columns"] if not c.get("archived")}
        missing = sorted(labels - live)
        if missing:
            found.append(f"{label}: missing column labels {missing}.")
    return found


def build_command(dry_run: bool) -> list[str]:
    command = [
        sys.executable,
        str(IMPORTER),
        "--yaml",
        str(YAML),
        "--only",
        TABLE,
        "--max-rows",
        str(CEILING),
        "--max-agg-rows",
        str(CEILING),
    ]
    if dry_run:
        command.append("--dry-run")
    return command


def dry_run_exit_is_expected(output: str) -> bool:
    """A dry run never writes, so the importer counts every planned row as unaccounted and exits 1.

    That is the importer's own accounting (scripts/betty/import_dashboard_tables.py `clean`), not a
    failure: accept the exit only when unaccounted equals the planned source rows. Every other check still runs.
    """
    rows = ROWS_LINE.search(output)
    return rows is not None and rows.group(1) == rows.group(2) and rows.group(1) != "0"


def problems(output: str, returncode: int, dry_run: bool) -> list[str]:
    """Every reason this run must count as failed; an empty list means it is clean."""
    found: list[str] = []
    if returncode != 0 and not (dry_run and dry_run_exit_is_expected(output)):
        found.append(f"importer exited {returncode}")
    if f"{TABLE}:" not in output:
        found.append(f"{TABLE} missing from the importer output")
    for line in output.splitlines():
        if "SKIPPED" in line or "FAILED" in line:
            found.append(line.strip())
    for name, count in SOURCE_LINE.findall(output):
        if int(count) > CEILING:
            found.append(f"{name} source={count} is over the {CEILING}-row ceiling")
    summary = SUMMARY_LINE.search(output)
    if summary is None:
        found.append("no summary line in the importer output")
    elif summary.group(1) != "0":
        found.append(f"{summary.group(1)} table(s) skipped")
    return found


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--dry-run", action="store_true", help="preflight and read the source; no write"
    )
    mode.add_argument(
        "--write", action="store_true", help="preflight, then write the scope table"
    )
    args = parser.parse_args(argv)

    if not os.environ.get("SOURCE_DATABASE_URL"):
        sys.exit("Set SOURCE_DATABASE_URL.")
    api_url, token = os.environ.get("BETTYOS_API_URL"), os.environ.get("BETTYOS_TOKEN")
    if not (api_url and token):
        sys.exit(
            "Set BETTYOS_API_URL and BETTYOS_TOKEN (the preflight reads the destination in both modes)."
        )

    importer = load_importer()
    bindings = json.loads(BINDINGS.read_text(encoding="utf-8"))
    try:
        found = preflight(importer.Api(api_url, token), required_labels(bindings))
    except importer.ApiError as exc:
        found = [f"AgenticOS Tables API: {exc}"]
    if found:
        print(
            "EXECUTIVE LOAD REFUSED by preflight; nothing was imported:",
            file=sys.stderr,
        )
        for reason in found:
            print(f"  - {reason}", file=sys.stderr)
        return 1
    print(
        f"EXECUTIVE PREFLIGHT OK: {', '.join(sorted(required_labels(bindings)))}",
        flush=True,
    )

    run = subprocess.run(
        build_command(args.dry_run),
        capture_output=True,
        text=True,
        env=os.environ,
        check=False,
    )
    output = run.stdout + run.stderr
    print(output, end="")
    found = problems(output, run.returncode, args.dry_run)
    if found:
        print("EXECUTIVE LOAD FAILED:", file=sys.stderr)
        for reason in found:
            print(f"  - {reason}", file=sys.stderr)
        return 1
    print(f"EXECUTIVE LOAD OK ({'dry run' if args.dry_run else 'written'}): {TABLE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
