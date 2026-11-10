#!/usr/bin/env python3
"""Validate and optionally load the bounded Landscape data contract.

This wrapper never invents a combined Landscape table. It preflights the five
existing copied Betty Tables used by the supported contract, refuses any table
over the 1,000-record ceiling, and reports source panels whose exact fields are
not available in this bounded manifest. ``--dry-run`` performs no writes.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

CEILING = 1000
PREFIX = "Betty · "
HERE = Path(__file__).resolve().parent
MANIFEST = HERE / "landscape_bindings.json"
IMPORTER = HERE.parent / "betty" / "import_dashboard_tables.py"


def load_manifest() -> dict[str, Any]:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if manifest.get("manifest_type") != "internal_table_contract_not_publish_artifact_bindings":
        raise ValueError("manifest must be explicitly marked as an internal table contract")
    bindings = manifest.get("bindings", [])
    if len(bindings) > 5:
        raise ValueError("Landscape manifest exceeds the five-binding ceiling")
    for binding in bindings:
        if int(binding["limit"]) > CEILING:
            raise ValueError(f"{binding['name']} exceeds the {CEILING}-record ceiling")
        if not binding["fields"] or not binding["key"]:
            raise ValueError(f"{binding['name']} needs non-empty fields and key")
    return manifest


def semantic_check(rows: list[dict[str, Any]]) -> list[str]:
    """Check scope disjointness, null-preserving coverage and totals.

    Rows are the normalized contract used by fixtures and by a future adapter.
    A null count is missing coverage, never zero. Country and sector scopes must
    not overlap for the same source slice.
    """
    errors: list[str] = []
    seen: set[tuple[str, str, str]] = set()
    country_totals: dict[str, int] = {}
    scoped_totals: dict[str, int] = {}
    for row in rows:
        country = row.get("country_code")
        sector = row.get("sector") or "all"
        if country is None:
            errors.append("country_code is required")
        count = row.get("headcount")
        if count is None:
            if row.get("coverage") != "missing":
                errors.append("null headcount must carry coverage=missing")
        elif count < 0:
            errors.append("headcount cannot be negative")
        else:
            if sector == "all":
                country_totals[str(country)] = country_totals.get(str(country), 0) + count
            else:
                scoped_totals[str(country)] = scoped_totals.get(str(country), 0) + count
        key = (str(country), str(row.get("role_family") or row.get("service_line") or ""), sector)
        if key in seen:
            errors.append(f"duplicate scoped row: {key}")
        seen.add(key)
    for country, scoped_total in scoped_totals.items():
        country_total = country_totals.get(country)
        if country_total is not None and scoped_total > country_total:
            errors.append(f"sector-scoped total exceeds country total for {country}")
    return errors


def run_import(binding: dict[str, Any], dry_run: bool) -> tuple[int, str]:
    command = [
        sys.executable,
        str(IMPORTER),
        "--only",
        binding["table"].removeprefix(PREFIX),
        "--max-rows",
        str(CEILING),
        "--max-agg-rows",
        str(CEILING),
    ]
    if dry_run:
        command.append("--dry-run")
    result = subprocess.run(command, capture_output=True, text=True, env=os.environ, check=False)
    return result.returncode, result.stdout + result.stderr


class ApiClient:
    """Read-only API client matching the importer's public-base normalization."""

    def __init__(self, base: str, token: str):
        self.base = base.rstrip("/") + "/api/v1"
        self.token = token

    def call(self, method: str, path: str) -> dict[str, Any]:
        request = urllib.request.Request(
            self.base + path,
            method=method,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Accept": "application/json",
                "User-Agent": "betty-landscape-loader/1",
            },
        )
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.load(response)


def preflight(manifest: dict[str, Any], api: Any | None = None) -> list[str]:
    api = api or ApiClient(os.environ["BETTYOS_API_URL"], os.environ["BETTYOS_TOKEN"])
    problems: list[str] = []
    for binding in manifest["bindings"]:
        label = binding["table"]
        listed = api.call("GET", "/tables?" + urllib.parse.urlencode({"q": label, "limit": 100}))
        table = next((item for item in listed.get("items", []) if item.get("name") == label and not item.get("archived_at")), None)
        if table is None:
            problems.append(f"{label}: table not found")
            continue
        if table.get("visibility") != "org":
            problems.append(f"{label}: visibility must be org")
        record_count = table.get("record_count")
        if not isinstance(record_count, int):
            problems.append(f"{label}: record_count is absent or not an integer")
            continue
        if record_count > CEILING:
            problems.append(f"{label}: record_count exceeds {CEILING}")
        detail = api.call("GET", f"/tables/{table['id']}")
        labels = {column.get("label") for column in detail.get("columns", []) if not column.get("archived")}
        missing = sorted(set(binding["fields"]) - labels)
        if missing:
            problems.append(f"{label}: missing labels {missing}")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--write", action="store_true")
    args = parser.parse_args(argv)

    try:
        manifest = load_manifest()
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"LANDSCAPE LOAD REFUSED: {exc}", file=sys.stderr)
        return 1
    if not os.environ.get("SOURCE_DATABASE_URL"):
        print("LANDSCAPE LOAD REFUSED: set SOURCE_DATABASE_URL", file=sys.stderr)
        return 1
    if not (os.environ.get("BETTYOS_API_URL") and os.environ.get("BETTYOS_TOKEN")):
        print("LANDSCAPE LOAD REFUSED: --dry-run and --write need BETTYOS_API_URL and BETTYOS_TOKEN for read-only preflight", file=sys.stderr)
        return 1

    try:
        problems = preflight(manifest)
    except (OSError, ValueError, KeyError) as exc:
        print(f"LANDSCAPE PREFLIGHT FAILED: {exc}", file=sys.stderr)
        return 1
    if problems:
        print("LANDSCAPE LOAD REFUSED by read-only preflight:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1

    print(f"LANDSCAPE CONTRACT OK: {len(manifest['bindings'])} bindings, ceiling={CEILING}")
    print(f"BLOCKED PANELS: {len(manifest['blocked_panels'])}; no fabricated fallback will be loaded")
    for binding in manifest["bindings"]:
        code, output = run_import(binding, args.dry_run)
        print(f"[{binding['name']}] importer_exit={code}")
        print(output, end="")
        if code:
            print(f"LANDSCAPE LOAD REFUSED: importer exited {code} for {binding['name']}", file=sys.stderr)
            return 1
        if "SKIPPED" in output or "FAILED" in output:
            print(f"LANDSCAPE LOAD REFUSED: importer rejected {binding['name']}", file=sys.stderr)
            return 1
    print(f"LANDSCAPE LOAD OK ({'dry run' if args.dry_run else 'written'}): supported contract only")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

