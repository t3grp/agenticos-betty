#!/usr/bin/env python3
"""Create the three Betty research tables in AgenticOS Tables: observations, findings, briefs.

Dry-run is the default and makes no network call. It prints the plan: each table, its
visibility and its columns.

    BETTYOS_API_URL=https://bettyos-api.example  BETTYOS_TOKEN=<API key> \
        python scripts/betty/create_research_tables.py --apply

- Each table is named "Betty · research_<name>", the prefix `resolveBettyTable` reads.
- Visibility is `team`, not `org`, until the scope decision (design D1) is made.
- A table with that name already there gets a 409 from the API; it is reported and left
  unchanged. Nothing is altered or deleted.
- The API key needs permission to create tables. Use an API key, not a login JWT.
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, TextIO

VISIBILITY = "team"
NAME_PREFIX = "Betty · research_"
USER_AGENT = "betty-research-table-setup"
EVIDENCE_COLUMNS = [
    ("source_url", "url"),
    ("binding_key", "text"),
    ("retrieved_at", "datetime"),
    ("exported_at", "datetime"),
    ("content_sha256", "text"),
    ("checksum_sha256", "text"),
]
FIGURE_STATUS = ("value", "withheld")
PRIVACY_STATUS = ("pass", "block")
WITHHELD_REASONS = ("small_count",)
UNIT_VALUES = ("count", "percent", "ratio", "currency")


@dataclass(frozen=True)
class Column:
    label: str
    type: str
    options: tuple[str, ...] = ()


@dataclass(frozen=True)
class TableSpec:
    name: str
    description: str
    columns: list[Column]

    def payload(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "visibility": VISIBILITY,
            "columns": [
                {
                    "label": c.label,
                    "type": c.type,
                    "nullable": True,
                    "options": [{"label": o} for o in c.options],
                }
                for c in self.columns
            ],
        }


def _evidence() -> list[Column]:
    return [Column(label, kind) for label, kind in EVIDENCE_COLUMNS]


def _row_id() -> Column:
    return Column("row_id", "text")


TABLES: tuple[TableSpec, ...] = (
    TableSpec(
        name=NAME_PREFIX + "observations",
        description="Collector output: one row per fetched figure. Written by the collector only.",
        columns=[
            _row_id(),
            Column("source_group", "text"),
            Column("collected_on", "date"),
            Column("country", "text"),
            Column("metric", "text"),
            Column("as_of_month", "text"),
            Column("period_start", "date"),
            Column("period_end", "date"),
            Column("raw_value", "number"),
            Column("figure", "number"),
            Column("n", "integer"),
            Column("unit", "single_select", UNIT_VALUES),
            Column("figure_status", "single_select", FIGURE_STATUS),
            Column("withheld_reason", "single_select", WITHHELD_REASONS),
            *_evidence(),
        ],
    ),
    TableSpec(
        name=NAME_PREFIX + "findings",
        description="Analyst output, checked and privacy-reviewed before any brief cites it.",
        columns=[
            _row_id(),
            Column("claim", "long_text"),
            Column("period_start", "date"),
            Column("period_end", "date"),
            Column("figure", "number"),
            Column("raw_value", "number"),
            Column("n", "integer"),
            Column("unit", "single_select", UNIT_VALUES),
            Column("figure_status", "single_select", FIGURE_STATUS),
            Column("withheld_reason", "single_select", WITHHELD_REASONS),
            Column("observation_ids", "long_text"),
            Column("status", "single_select", ("draft", "verified", "disputed")),
            Column("check_status", "single_select", ("pending", "verified", "disputed")),
            Column("check_note", "long_text"),
            Column("privacy_status", "single_select", PRIVACY_STATUS),
            *_evidence(),
        ],
    ),
    TableSpec(
        name=NAME_PREFIX + "briefs",
        description="Daily brief rows. Only verified, passing findings are cited.",
        columns=[
            _row_id(),
            Column("brief_date", "date"),
            Column("source_group", "text"),
            Column("summary", "long_text"),
            Column("finding_ids", "long_text"),
            Column("status", "single_select", ("draft", "published")),
            Column("privacy_status", "single_select", PRIVACY_STATUS),
        ],
    ),
)


def plan_lines(tables: tuple[TableSpec, ...] = TABLES) -> list[str]:
    lines: list[str] = []
    for t in tables:
        lines.append(f"{t.name}  visibility={VISIBILITY}  columns={len(t.columns)}")
        lines.extend(f"    {c.label}: {c.type}" for c in t.columns)
    return lines


STOP_CODES = frozenset({401, 403})


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse every redirect. A 3xx is a failure for its table, never a second request."""

    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: object,
        code: int,
        msg: str,
        headers: object,
        newurl: str,
    ) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirect())


@dataclass(frozen=True)
class Outcome:
    name: str
    text: str
    ok: bool
    stop_code: int | None = None


def _headers(token: str, *, body: bool) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }
    if body:
        headers["Content-Type"] = "application/json"
    return headers


def _get_json(api_url: str, token: str, path: str) -> Any:
    req = urllib.request.Request(  # noqa: S310 - operator-set BETTYOS_API_URL, not user input
        api_url.rstrip("/") + path, method="GET", headers=_headers(token, body=False)
    )
    with _OPENER.open(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def schema_matches(spec: TableSpec, detail: Any) -> bool:
    """True when a live table has the visibility and the live columns this spec creates."""
    if not isinstance(detail, dict) or detail.get("visibility") != VISIBILITY:
        return False
    live = [c for c in detail.get("columns") or [] if not c.get("archived")]
    actual = {
        (
            c.get("label"),
            c.get("type"),
            tuple(sorted(o.get("label") for o in c.get("options") or [])),
        )
        for c in live
    }
    expected = {(c.label, c.type, tuple(sorted(c.options))) for c in spec.columns}
    return len(live) == len(spec.columns) and actual == expected


def verify_existing(api_url: str, token: str, spec: TableSpec) -> Outcome:
    """A 409 means a table with this name exists. It counts as unchanged only when its
    visibility and live columns match this spec; anything else is a failure."""
    unverified = "exists, schema not verified"
    try:
        query = urllib.parse.urlencode({"q": spec.name, "limit": 100})
        listing = _get_json(api_url, token, f"/api/v1/tables?{query}")
        match = next((i for i in listing.get("items", []) if i.get("name") == spec.name), None)
        if match is None:
            return Outcome(spec.name, unverified, ok=False)
        detail = _get_json(api_url, token, f"/api/v1/tables/{match['id']}")
    except urllib.error.HTTPError as exc:
        stop = exc.code if exc.code in STOP_CODES else None
        return Outcome(spec.name, unverified, ok=False, stop_code=stop)
    except Exception as exc:  # reported for this table only; the message is not printed
        return Outcome(spec.name, f"{unverified} ({type(exc).__name__})", ok=False)
    if schema_matches(spec, detail):
        return Outcome(spec.name, "exists, schema matches", ok=True)
    return Outcome(spec.name, "exists, schema differs", ok=False)


def create(api_url: str, token: str, spec: TableSpec) -> Outcome:
    """Create one table. Every failure is returned as this table's outcome, never raised."""
    try:
        req = urllib.request.Request(  # noqa: S310 - operator-set BETTYOS_API_URL, not user input
            api_url.rstrip("/") + "/api/v1/tables",
            data=json.dumps(spec.payload()).encode(),
            method="POST",
            headers=_headers(token, body=True),
        )
        with _OPENER.open(req, timeout=60):
            return Outcome(spec.name, "created", ok=True)
    except urllib.error.HTTPError as exc:
        if exc.code == 409:
            return verify_existing(api_url, token, spec)
        stop = exc.code if exc.code in STOP_CODES else None
        return Outcome(spec.name, f"failed (HTTP {exc.code})", ok=False, stop_code=stop)
    except Exception as exc:  # the failure is reported for this table; the others still run
        # Only the exception type is printed: messages can carry a URL or a token.
        return Outcome(spec.name, f"failed ({type(exc).__name__})", ok=False)


def apply_all(api_url: str, token: str, tables: tuple[TableSpec, ...] = TABLES) -> list[Outcome]:
    """Create each table in turn. A 401 or 403 means the key is refused, so the rest are not tried."""
    outcomes: list[Outcome] = []
    stop: int | None = None
    for spec in tables:
        if stop is not None:
            outcomes.append(
                Outcome(spec.name, f"not attempted (stopped after HTTP {stop})", ok=False)
            )
            continue
        outcome = create(api_url, token, spec)
        outcomes.append(outcome)
        stop = outcome.stop_code
    return outcomes


def https_base(value: str) -> bool:
    """True for an https URL with a host and no userinfo. The URL itself is never printed."""
    try:
        parts = urllib.parse.urlsplit(value)
        _ = parts.port  # raises ValueError for a malformed port
    except ValueError:
        return False
    return (
        parts.scheme == "https" and bool(parts.hostname) and not (parts.username or parts.password)
    )


def _say(text: str, stream: TextIO | None = None) -> None:
    (stream or sys.stdout).write(text + "\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="create the tables (default: dry-run)")
    args = parser.parse_args(argv)

    if not args.apply:
        _say("DRY RUN: no request sent. Pass --apply to create these tables.")
        _say("\n".join(plan_lines()))
        return 0

    api_url = os.environ.get("BETTYOS_API_URL", "")
    token = os.environ.get("BETTYOS_TOKEN", "")
    if not api_url or not token:
        _say("BETTYOS_API_URL and BETTYOS_TOKEN are required with --apply", sys.stderr)
        return 2
    if not https_base(api_url):
        _say("BETTYOS_API_URL must be an https URL with a host", sys.stderr)
        return 2
    outcomes = apply_all(api_url, token)
    for outcome in outcomes:
        _say(f"{outcome.name}: {outcome.text}")
    return 0 if all(outcome.ok for outcome in outcomes) else 1


if __name__ == "__main__":
    raise SystemExit(main())
