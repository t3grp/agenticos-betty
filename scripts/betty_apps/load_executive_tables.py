#!/usr/bin/env python3
"""Load the two Executive page tables from Betty's source, refusing anything over 1000 rows.

Wraps scripts/betty/import_dashboard_tables.py with executive_tables.yaml. Pass exactly one of:
  --dry-run  read the source and report the plan; no API call is made
  --write    send rows to AgenticOS Tables (needs BETTYOS_API_URL and BETTYOS_TOKEN)

The importer exits 0 when it skips a table for size, so this wrapper checks its output too:
any SKIPPED or FAILED table, any source above the ceiling, or a missing table exits 1.
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

CEILING = 1000
HERE = Path(__file__).resolve().parent
YAML = HERE / "executive_tables.yaml"
IMPORTER = HERE.parent / "betty" / "import_dashboard_tables.py"
TABLES = ("dashboard_workforce_scope_rollup", "insight_card_stream")
SOURCE_LINE = re.compile(r"^(\S+): (?:query )?source=(\d+)", re.MULTILINE)
SUMMARY_LINE = re.compile(r"Tables: \d+ started, (\d+) skipped\.")
ROWS_LINE = re.compile(r"Rows: source=(\d+) .*unaccounted=(\d+);")


def build_command(dry_run: bool) -> list[str]:
    command = [
        sys.executable,
        str(IMPORTER),
        "--yaml",
        str(YAML),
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
    for name in TABLES:
        if f"{name}:" not in output:
            found.append(f"{name} missing from the importer output")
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
    mode.add_argument("--dry-run", action="store_true", help="read the source only; no API call")
    mode.add_argument("--write", action="store_true", help="write to AgenticOS Tables")
    args = parser.parse_args(argv)

    if not os.environ.get("SOURCE_DATABASE_URL"):
        sys.exit("Set SOURCE_DATABASE_URL.")
    if args.write and not (os.environ.get("BETTYOS_API_URL") and os.environ.get("BETTYOS_TOKEN")):
        sys.exit("--write needs BETTYOS_API_URL and BETTYOS_TOKEN.")

    run = subprocess.run(build_command(args.dry_run), capture_output=True, text=True, env=os.environ, check=False)
    output = run.stdout + run.stderr
    print(output, end="")
    found = problems(output, run.returncode, args.dry_run)
    if found:
        print("EXECUTIVE LOAD FAILED:", file=sys.stderr)
        for reason in found:
            print(f"  - {reason}", file=sys.stderr)
        return 1
    print(f"EXECUTIVE LOAD OK ({'dry run' if args.dry_run else 'written'}): {', '.join(TABLES)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
