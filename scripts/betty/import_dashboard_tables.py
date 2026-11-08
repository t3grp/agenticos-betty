#!/usr/bin/env python3
"""Copy Betty dashboard tables from a source Postgres into AgenticOS Tables (virtual tables).

Run outside the app. Needs `psycopg2` and `pyyaml`.

    SOURCE_DATABASE_URL=postgresql://...  BETTYOS_API_URL=https://bettyos-api.t3.group \
    BETTYOS_TOKEN=<API key>  python scripts/betty/import_dashboard_tables.py [--dry-run] [--only NAME]

- Source is read in a READ ONLY transaction, schema `betty_workforce`. Nothing is written there.
- BETTYOS_TOKEN is sent as `Authorization: Bearer <token>`: an AgenticOS API key (or a login JWT)
  of a member who can create and edit tables. Use an API key: a login JWT expires after 30 minutes
  and a long run then fails with 401 (reported per table as SKIPPED, exit 1).
- Each table in dashboard_tables.yaml becomes a virtual table "Betty · <name>", visibility `org`.
  A table with that name already there is reused (columns matched by label), never altered.
  Source columns named created_at, updated_at, created_by or updated_by (reserved by AgenticOS)
  are imported as source_<name>.
- Rows go in 200 at a time with `update_existing`, keyed by the source primary key (or a row hash
  when there is none), so a rerun updates rows in place and creates no duplicates. Rows deleted at
  the source are not removed here.
- A table over the limits (rows, columns, or the estimated JSON total against --max-storage-bytes) is
  skipped and reported, never truncated. Each table's estimated JSON size is printed before it is written.
- Limits: --max-rows / --max-storage-bytes, or the server's TABLES_MAX_RECORDS_PER_TABLE and
  TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION; defaults 300000 rows and 6 GB, as set on live BettyOS.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import psycopg2
import yaml

SCHEMA = "betty_workforce"
BATCH = 200  # MAX_BATCH in app/schemas/virtual_table.py
MAX_COLUMNS = 100  # MAX_COLUMNS, same file
MAX_TEXT = 1_000  # MAX_TEXT in app/services/virtual_tables/types.py
MAX_LABEL = 64
MAX_EXTERNAL_ID = 255
DEFAULT_YAML = Path(__file__).with_name("dashboard_tables.yaml")
# Same names and defaults as the server's TABLES_MAX_* settings on live BettyOS (app/core/config.py).
DEFAULT_MAX_ROWS = 300_000
DEFAULT_MAX_STORAGE_BYTES = 6_442_450_944
# Column labels the server reserves for record metadata (RECORD_METADATA_FIELDS in
# app/schemas/virtual_table.py); a source column with one of these names is imported as source_<name>.
RESERVED_LABELS = {"created_at", "updated_at", "created_by", "updated_by"}
COLUMN_ID_BYTES = 36  # a record keys each cell by its column's UUID


@dataclass
class Result:
    name: str
    source_rows: int = 0
    created: int = 0
    updated: int = 0
    failed: int = 0
    first_error: str = ""
    est_bytes: int = 0
    skip: str = ""
    errored: bool = False

    def line(self) -> str:
        if self.skip:
            return f"{self.name}: source={self.source_rows} est_json={mb(self.est_bytes)} SKIPPED ({self.skip})"
        err = f" first_error={self.first_error}" if self.failed else ""
        return (
            f"{self.name}: source={self.source_rows} est_json={mb(self.est_bytes)} "
            f"written={self.created + self.updated} "
            f"(created={self.created} updated={self.updated}) failed={self.failed}{err}"
        )


def label_of(column: str) -> str:
    return f"source_{column}" if column.casefold() in RESERVED_LABELS else column


def mb(n: int) -> str:
    return f"{n / 1_048_576:.1f}MB"


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code = status, code


class Api:
    def __init__(self, base: str, token: str):
        self.base = base.rstrip("/") + "/api/v1"
        self.token = token

    def call(self, method: str, path: str, body: Any = None) -> Any:
        data = json.dumps(body).encode() if body is not None else None
        for attempt in range(6):
            req = urllib.request.Request(
                self.base + path,
                data=data,
                method=method,
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=120) as res:
                    raw = res.read()
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as exc:
                raw = exc.read().decode(errors="replace")
                if exc.code == 429 and attempt < 5:
                    time.sleep(min(float(exc.headers.get("Retry-After") or 5), 60))
                    continue
                code, message = "HTTP_ERROR", raw[:200]
                try:
                    err = json.loads(raw).get("error", {})
                    code, message = err.get("code", code), err.get("message", message)
                except (ValueError, AttributeError):
                    pass
                raise ApiError(exc.code, code, message) from None
        raise ApiError(429, "RATE_LIMIT_EXCEEDED", "still rate limited after retries")


def column_type(pg_type: str, max_len: int | None) -> str:
    """Postgres type -> virtual-table column type."""
    t = pg_type.lower()
    if t in ("smallint", "integer", "bigint"):
        return "integer"
    if t.startswith(("numeric", "double", "real")):
        return "number"
    if t == "boolean":
        return "boolean"
    if t == "date":
        return "date"
    if t.startswith("timestamp"):
        return "datetime"
    if t in ("jsonb", "json") or t.endswith("[]"):
        return "long_text"
    return "long_text" if (max_len or 0) > MAX_TEXT else "text"


def cell(value: Any, ctype: str) -> Any:
    """A source value as the JSON cell its column takes; None means leave the cell empty."""
    if value is None:
        return None
    if ctype == "integer":
        return int(value)
    if ctype == "number":
        number = float(value) if isinstance(value, Decimal) else value
        return None if isinstance(number, float) and not math.isfinite(number) else number
    if ctype == "boolean":
        return bool(value)
    if ctype in ("date", "datetime"):
        return value.isoformat() if isinstance(value, (date, datetime)) else str(value)
    if isinstance(value, (dict, list)):
        value = json.dumps(value, default=str, ensure_ascii=False)
    return str(value).replace("\x00", "")


@dataclass
class SourceTable:
    name: str
    columns: list[tuple[str, str]]  # (name, pg type)
    key: list[str]
    rows: int = 0
    est_bytes: int = 0
    types: dict[str, str] = field(default_factory=dict)


def describe(cur, name: str, key_override: list[str] | None) -> SourceTable | None:
    cur.execute(
        """select a.attname, format_type(a.atttypid, a.atttypmod)
             from pg_attribute a join pg_class c on c.oid = a.attrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = %s and c.relname = %s and c.relkind in ('r','v','m')
              and a.attnum > 0 and not a.attisdropped order by a.attnum""",
        (SCHEMA, name),
    )
    columns = cur.fetchall()
    if not columns:
        return None
    key = key_override or []
    if not key:
        cur.execute(
            """select a.attname from pg_index i join pg_class c on c.oid = i.indrelid
                 join pg_namespace n on n.oid = c.relnamespace
                 join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
                where n.nspname = %s and c.relname = %s and i.indisprimary
                order by array_position(i.indkey::int[], a.attnum)""",
            (SCHEMA, name),
        )
        key = [r[0] for r in cur.fetchall()]
    return SourceTable(name, columns, key)


def classify(cur, table: SourceTable) -> None:
    ident = f'"{SCHEMA}"."{table.name}"'
    cur.execute(f"select count(*) from {ident}")
    table.rows = cur.fetchone()[0]
    textual = [c for c, t in table.columns if t in ("text", "uuid") or t.startswith(("char", "var"))]
    lengths: dict[str, int | None] = {}
    if textual and table.rows:
        exprs = ", ".join(f'max(char_length("{c}"::text))' for c in textual)
        cur.execute(f"select {exprs} from {ident}")
        lengths = dict(zip(textual, cur.fetchone(), strict=True))
    table.types = {c: column_type(t, lengths.get(c)) for c, t in table.columns}
    table.est_bytes = estimate_bytes(cur, table)


def estimate_bytes(cur, table: SourceTable) -> int:
    """JSON payload a table will hold: each row as JSON, with its keys swapped for 36-byte column ids.

    An estimate of what the server stores in `values`, not of its indexes or history rows.
    """
    if not table.rows:
        return 0
    names = [c for c, _ in table.columns]
    counts = ", ".join(f'count("{c}")' for c in names)
    cur.execute(
        f'select coalesce(sum(octet_length(to_jsonb(t)::text)), 0), {counts} '
        f'from "{SCHEMA}"."{table.name}" t'
    )
    total, *cells = cur.fetchone()
    return int(total) + sum(n * (COLUMN_ID_BYTES - len(c)) for n, c in zip(cells, names, strict=True))


def external_id(row: dict[str, Any], key: list[str], seen: dict[str, int]) -> str:
    if key:
        ident = "|".join(str(row[k]) for k in key)
    else:
        digest = hashlib.sha1(
            json.dumps(row, sort_keys=True, default=str).encode()
        ).hexdigest()
        seen[digest] = seen.get(digest, 0) + 1  # identical rows stay distinct
        ident = f"row:{digest}:{seen[digest]}"
    if len(ident) > MAX_EXTERNAL_ID:
        ident = "h:" + hashlib.sha1(ident.encode()).hexdigest()
    return ident


def ensure_table(api: Api, label: str, table: SourceTable) -> tuple[str, dict[str, str]]:
    """Find the virtual table by name or create it; return (table id, {source column: column id})."""
    found = api.call("GET", "/tables?" + urllib.parse.urlencode({"q": label, "limit": 100}))
    match = next((t for t in found["items"] if t["name"] == label), None)
    if match is None:
        created = api.call(
            "POST",
            "/tables",
            {
                "name": label,
                "description": f"Imported from {SCHEMA}.{table.name}",
                "visibility": "org",
                "columns": [
                    {"label": label_of(c), "type": table.types[c]} for c, _ in table.columns
                ],
            },
        )
        table_id, columns = created["id"], created["columns"]
    else:
        table_id = match["id"]
        columns = api.call("GET", f"/tables/{table_id}")["columns"]
    by_label = {c["label"]: c["id"] for c in columns if not c.get("archived")}
    missing = [c for c, _ in table.columns if label_of(c) not in by_label]
    if missing:
        raise ApiError(0, "COLUMNS_MISSING", f"existing table lacks columns {missing[:5]}")
    return table_id, {c: by_label[label_of(c)] for c, _ in table.columns}


def load(api: Api, conn, table: SourceTable, table_id: str, ids: dict[str, str], res: Result) -> None:
    names = [c for c, _ in table.columns]
    order = (" order by " + ", ".join(f'"{k}"' for k in table.key)) if table.key else ""
    cur = conn.cursor(name=f"imp_{table.name}"[:60])
    cur.itersize = BATCH
    cur.execute(f'select * from "{SCHEMA}"."{table.name}"{order}')
    seen: dict[str, int] = {}
    batch: list[dict[str, Any]] = []

    def flush() -> bool:
        if not batch:
            return True
        try:
            out = api.call(
                "POST",
                f"/tables/{table_id}/records/batch",
                {"records": batch, "update_existing": True},
            )
        except ApiError as exc:
            res.failed += len(batch)
            res.first_error = res.first_error or exc.code
            batch.clear()
            return exc.code != "QUOTA_EXCEEDED"
        res.created += out["created"]
        res.updated += out.get("updated", 0)
        res.failed += len(out["failed"])
        if out["failed"]:
            res.first_error = res.first_error or out["failed"][0]["code"]
        batch.clear()
        return True

    for values in cur:
        row = dict(zip(names, values, strict=True))
        cells = {}
        for name in names:
            value = cell(row[name], table.types[name])
            if value is not None:
                cells[ids[name]] = value
        batch.append({"external_id": external_id(row, table.key, seen), "values": cells})
        if len(batch) == BATCH and not flush():
            break
    else:
        flush()
    cur.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--yaml", type=Path, default=DEFAULT_YAML)
    parser.add_argument("--only", help="import just this source table")
    parser.add_argument(
        "--max-rows",
        type=int,
        default=int(os.environ.get("TABLES_MAX_RECORDS_PER_TABLE", DEFAULT_MAX_ROWS)),
        help="skip a table with more rows (env TABLES_MAX_RECORDS_PER_TABLE; default %(default)s)",
    )
    parser.add_argument(
        "--max-storage-bytes",
        type=int,
        default=int(
            os.environ.get("TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION", DEFAULT_MAX_STORAGE_BYTES)
        ),
        help="skip a table once the estimated JSON total would pass this "
        "(env TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION; default %(default)s)",
    )
    parser.add_argument("--dry-run", action="store_true", help="plan from the source only; no API calls")
    args = parser.parse_args()

    source_url = os.environ.get("SOURCE_DATABASE_URL")
    api_url, token = os.environ.get("BETTYOS_API_URL"), os.environ.get("BETTYOS_TOKEN")
    if not source_url or (not args.dry_run and not (api_url and token)):
        sys.exit("Set SOURCE_DATABASE_URL, and BETTYOS_API_URL and BETTYOS_TOKEN (not for --dry-run).")

    config = yaml.safe_load(args.yaml.read_text())
    prefix, max_rows = config["prefix"], args.max_rows
    budget, planned = args.max_storage_bytes, 0
    entries = [
        {"name": e} if isinstance(e, str) else e for e in config["tables"]
    ]
    if args.only:
        entries = [e for e in entries if e["name"] == args.only]
    api = None if args.dry_run else Api(api_url, token)

    conn = psycopg2.connect(source_url, options="-c default_transaction_read_only=on")
    conn.set_session(readonly=True)
    results: list[Result] = []
    for entry in entries:
        name = entry["name"]
        label = prefix + name
        res = Result(name)
        results.append(res)
        with conn.cursor() as cur:
            table = describe(cur, name, entry.get("key"))
            if table is None:
                res.skip = f"not found in {SCHEMA}"
                print(res.line(), flush=True)
                continue
            classify(cur, table)
        res.source_rows = table.rows
        missing_key = [k for k in table.key if k not in dict(table.columns)]
        if len(label) > MAX_LABEL:
            res.skip = f"name over {MAX_LABEL} characters"
        elif missing_key:
            res.skip = f"key columns not found: {missing_key}"
        elif len(table.columns) > MAX_COLUMNS:
            res.skip = f"{len(table.columns)} columns > {MAX_COLUMNS}"
        elif table.rows > max_rows:
            res.skip = f"{table.rows} rows > {max_rows} per table"
        elif planned + table.est_bytes > budget:
            res.skip = f"estimated total would pass {mb(budget)} storage"
        res.est_bytes = table.est_bytes
        if res.skip:
            print(res.line(), flush=True)
            continue
        planned += table.est_bytes
        if api is None:
            print(
                f"{name}: source={table.rows} columns={len(table.columns)} "
                f"est_json={mb(table.est_bytes)} (running {mb(planned)}) would import",
                flush=True,
            )
            continue
        print(f"{name}: writing {table.rows} rows, est_json={mb(table.est_bytes)} (running {mb(planned)})", flush=True)
        try:
            table_id, ids = ensure_table(api, label, table)
            load(api, conn, table, table_id, ids, res)
        except ApiError as exc:
            res.skip = f"API {exc}"
            res.errored = True
        print(res.line(), flush=True)
    conn.rollback()
    conn.close()

    done = [r for r in results if not r.skip]
    print(
        f"\nTables: {len(done)} imported, {len(results) - len(done)} skipped. "
        f"Rows: source={sum(r.source_rows for r in done)} "
        f"created={sum(r.created for r in done)} updated={sum(r.updated for r in done)} "
        f"failed={sum(r.failed for r in done)} est_json_total={mb(planned)} of {mb(budget)}"
    )
    return 1 if any(r.failed or r.errored for r in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())
