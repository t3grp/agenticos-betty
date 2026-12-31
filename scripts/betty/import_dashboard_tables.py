#!/usr/bin/env python3
"""Copy Betty dashboard tables from a source Postgres into AgenticOS Tables (virtual tables).

Run outside the app. Needs `psycopg2` and `pyyaml`.

    SOURCE_DATABASE_URL=postgresql://...  BETTYOS_API_URL=https://bettyos-api.t3.group \
    BETTYOS_TOKEN=<API key>  python scripts/betty/import_dashboard_tables.py [--dry-run] [--only NAME]

- Source is read in a READ ONLY transaction, schema `betty_workforce`. Nothing is written there.
- An entry with `query:` is a read-only aggregate: a single SELECT (or WITH ... SELECT) over betty_workforce,
  run in that same read-only transaction. It needs `key:` (columns that identify one result row) and becomes
  a table like any other. It must return at most --max-agg-rows rows (default 5000), else it is skipped and
  reported: dashboard aggregates are per country / level / capability / date, never one row per person.
- BETTYOS_TOKEN is sent as `Authorization: Bearer <token>`: an AgenticOS API key (or a login JWT)
  of a member who can create and edit tables. Use an API key: a login JWT expires after 30 minutes
  and a long run then fails with 401 (rows not sent are reported as not written, exit 1).
- Each table in dashboard_tables.yaml becomes a virtual table "Betty · <name>", visibility `org`.
  A table with that name already there is reused (columns matched by label), never altered.
  Source columns named created_at, updated_at, created_by or updated_by (reserved by AgenticOS)
  are imported as source_<name>.
- Rows go in 200 at a time with `update_existing`, keyed by the `key:` columns in the YAML, so a rerun
  updates changed rows in place and creates no duplicates. A table with `mode: replace` (no primary key)
  is keyed by a row hash: after loading, records whose source row is gone are deleted. Keyed tables do
  not delete rows removed at the source.
- The five DDSS outputs and the two paired SG views are staged together and reconciled in one API
  transaction. A query, schema, or row validation failure aborts the whole seven-table snapshot.
- Quota or auth stops a table: every row not sent is counted "not written", the summary adds up
  (source = written + unchanged + failed + too_large + skipped + not written) and the exit code is 1.
- A table over the limits (rows, columns, or the estimated JSON total against --max-storage-bytes) is
  skipped and reported, never truncated. Each table's estimated JSON size is printed before it is written.
- Limits: --max-rows / --max-storage-bytes, or the server's TABLES_MAX_RECORDS_PER_TABLE,
  TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION and TABLES_MAX_RECORD_BYTES (defaults 100000, 1 GiB, 1000000: the
  server's). Run with the API's own values. A record over the record limit is not sent and is reported.
"""

import argparse
import hashlib
import json
import math
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, BinaryIO

import psycopg2
import yaml

SCHEMA = "betty_workforce"
BATCH = 200  # MAX_BATCH in app/schemas/virtual_table.py
BETTY_DDSS_SNAPSHOT_TABLES = frozenset(
    {
        "agg_ddss_demand_country",
        "agg_ddss_demand_status",
        "agg_ddss_supply_stage",
        "agg_ddss_cluster_gap",
        "agg_ddss_skill_heatmap",
        "agg_sg_planning",
        "agg_sg_account_vision_native",
    }
)
BETTY_DDSS_SNAPSHOT_ENDPOINT = "/tables/imports/betty-ddss-joint-snapshot"
MAX_COLUMNS = 100  # MAX_COLUMNS, same file
MAX_TEXT = 1_000  # MAX_TEXT in app/services/virtual_tables/types.py
MAX_LABEL = 64
MAX_EXTERNAL_ID = 255
DEFAULT_MAX_AGG_ROWS = 5_000
# Cloudflare in front of the API blocks Python's default User-Agent (error 1010).
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36 betty-dashboard-import"
)
DEFAULT_YAML = Path(__file__).with_name("dashboard_tables.yaml")
# The server's TABLES_MAX_* settings and their defaults (app/core/config.py). Run the importer with the
# same environment as the API, so a limit raised there is raised here.
DEFAULT_MAX_ROWS = 100_000
DEFAULT_MAX_STORAGE_BYTES = 1_073_741_824
DEFAULT_MAX_RECORD_BYTES = 1_000_000
MAX_REPLACE_ROWS = (
    10_000  # a listing cannot page past MAX_SKIP (10,000) in app/schemas/virtual_table.py
)
SAMPLE_KEYS = 5
STOP_CODES = {"NETWORK_ERROR", "QUOTA_EXCEEDED", "AUTHENTICATION_ERROR", "AUTHORIZATION_ERROR"}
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
    unchanged: int = 0
    failed: int = 0
    too_large: int = 0
    too_large_keys: list[str] = field(default_factory=list)
    not_written: int = 0  # rows never sent: the run stopped on `stop`
    pruned: int = 0
    first_error: str = ""
    est_bytes: int = 0
    skip: str = ""  # the table was not started; all its rows are skipped
    stop: str = ""  # quota or error that ended the table early
    errored: bool = False

    @property
    def skipped(self) -> int:
        return self.source_rows if self.skip else 0

    def accounted(self) -> int:
        return (
            self.created
            + self.updated
            + self.unchanged
            + self.failed
            + self.too_large
            + self.not_written
            + self.skipped
        )

    def line(self) -> str:
        if self.skip:
            return f"{self.name}: source={self.source_rows} est_json={mb(self.est_bytes)} SKIPPED ({self.skip})"
        parts = [
            f"{self.name}: source={self.source_rows} est_json={mb(self.est_bytes)}",
            f"written={self.created + self.updated} (created={self.created} updated={self.updated})",
            f"unchanged={self.unchanged} failed={self.failed}",
        ]
        if self.first_error and self.failed:
            parts.append(f"first_error={self.first_error}")
        if self.too_large:
            parts.append(
                f"too_large={self.too_large} (> record limit; first keys {self.too_large_keys})"
            )
        if self.not_written:
            parts.append(f"NOT WRITTEN ({self.stop})={self.not_written}")
        if self.pruned:
            parts.append(f"pruned={self.pruned}")
        return " ".join(parts)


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
            req = urllib.request.Request(  # noqa: S310 - operator-set BETTYOS_URL / BETTYOS_API_URL, not user input
                self.base + path,
                data=data,
                method=method,
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "User-Agent": USER_AGENT,
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310 - operator-set BETTYOS_URL / BETTYOS_API_URL, not user input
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
            except (
                urllib.error.URLError,
                OSError,
            ) as exc:  # connection refused or reset, DNS, timeout
                raise ApiError(0, "NETWORK_ERROR", str(exc)[:200]) from None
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
    query: str = ""  # a read-only aggregate SELECT; empty = the table betty_workforce.<name>
    rows: int = 0
    est_bytes: int = 0
    types: dict[str, str] = field(default_factory=dict)

    @property
    def source(self) -> str:
        """SQL relation to read from: the table itself, or the aggregate as a subquery."""
        return f"({self.query}) q" if self.query else f'"{SCHEMA}"."{self.name}" q'

    @property
    def origin(self) -> str:
        return "aggregate query over " + SCHEMA if self.query else f"{SCHEMA}.{self.name}"


@dataclass(frozen=True)
class SnapshotRange:
    offset: int
    size: int


class SnapshotValidationError(ValueError):
    """A safe scheduled-import rejection that never includes source row values."""


def require_joint_snapshot_file(snapshot: BinaryIO | None) -> BinaryIO:
    if snapshot is None:
        raise SnapshotValidationError("joint snapshot staging file is unavailable")
    return snapshot


def validate_joint_snapshot_response(table_results: dict[str, dict[str, Any]]) -> None:
    if set(table_results) != BETTY_DDSS_SNAPSHOT_TABLES:
        raise SnapshotValidationError("joint snapshot response is incomplete")
    expected_counts = {"created", "updated", "unchanged", "deleted"}
    if any(not expected_counts <= set(result) for result in table_results.values()):
        raise SnapshotValidationError("joint snapshot response counts are incomplete")


def check_query(name: str, query: str) -> str:
    """The aggregate's SQL, if it is one plain SELECT. The read-only transaction is the real guard."""
    text = query.strip().rstrip(";").strip()
    if ";" in text or not text.lower().startswith(("select", "with")):
        raise ValueError(f"{name}: query must be a single SELECT (or WITH ... SELECT) statement")
    return text


def describe_query(cur, name: str, query: str, key: list[str]) -> SourceTable | None:
    """Column names and Postgres types of an aggregate, read from the cursor of an empty run."""
    text = check_query(name, query)
    cur.execute(f"select * from ({text}) q limit 0")  # noqa: S608 - query text comes from the repo's dashboard_tables.yaml, not user input
    described = [(d.name, d.type_code) for d in cur.description]
    names = [n for n, _ in described]
    cur.execute(
        "select oid, format_type(oid, -1) from pg_type where oid = any(%s)",
        (sorted({t for _, t in described}),),
    )
    type_names = dict(cur.fetchall())
    columns = [(n, type_names[t]) for n, t in described]
    if len(set(names)) != len(names):
        raise ValueError(f"{name}: query returns duplicate column names")
    return SourceTable(name, columns, key, query=text)


def describe(cur, name: str, key: list[str]) -> SourceTable | None:
    cur.execute(
        """select a.attname, format_type(a.atttypid, a.atttypmod)
             from pg_attribute a join pg_class c on c.oid = a.attrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = %s and c.relname = %s and c.relkind in ('r','v','m')
              and a.attnum > 0 and not a.attisdropped order by a.attnum""",
        (SCHEMA, name),
    )
    columns = cur.fetchall()
    return SourceTable(name, columns, key) if columns else None


def classify(cur, table: SourceTable) -> None:
    # Local import: some script tests stub psycopg2 without its sql submodule.
    from psycopg2 import sql

    ident = table.source
    cur.execute(f"select count(*) from {ident}")  # noqa: S608 - identifiers come from the repo's dashboard_tables.yaml, not user input
    table.rows = cur.fetchone()[0]
    textual = [
        c for c, t in table.columns if t in ("text", "uuid") or t.startswith(("char", "var"))
    ]
    lengths: dict[str, int | None] = {}
    if textual and table.rows:
        exprs = sql.SQL(", ").join(
            sql.SQL("max(char_length({}::text))").format(sql.Identifier(c)) for c in textual
        )
        cur.execute(sql.SQL("select {} from {}").format(exprs, sql.SQL(ident)))
        lengths = dict(zip(textual, cur.fetchone(), strict=True))
    table.types = {c: column_type(t, lengths.get(c)) for c, t in table.columns}
    table.est_bytes = estimate_bytes(cur, table)


def estimate_bytes(cur, table: SourceTable) -> int:
    """JSON payload a table will hold: each row as JSON, with its keys swapped for 36-byte column ids.

    An estimate of what the server stores in `values`, not of its indexes or history rows.
    """
    if not table.rows:
        return 0
    # Local import: some script tests stub psycopg2 without its sql submodule.
    from psycopg2 import sql

    names = [c for c, _ in table.columns]
    counts = sql.SQL(", ").join(sql.SQL("count({})").format(sql.Identifier(c)) for c in names)
    cur.execute(
        sql.SQL("select coalesce(sum(octet_length(to_jsonb(q)::text)), 0), {} from {}").format(
            counts, sql.SQL(table.source)
        )
    )
    total, *cells = cur.fetchone()
    return int(total) + sum(
        n * (COLUMN_ID_BYTES - len(c)) for n, c in zip(cells, names, strict=True)
    )


def external_id(row: dict[str, Any], key: list[str], seen: dict[str, int]) -> str:
    """The record's identity: its source key, or (replace mode, no key) a hash of its content."""
    if key:
        ident = "|".join(str(row[k]) for k in key)
    else:
        digest = hashlib.sha1(
            json.dumps(row, sort_keys=True, default=str).encode(), usedforsecurity=False
        ).hexdigest()
        seen[digest] = seen.get(digest, 0) + 1  # identical rows stay distinct
        ident = f"row:{digest}:{seen[digest]}"
    if len(ident) > MAX_EXTERNAL_ID:
        ident = "h:" + hashlib.sha1(ident.encode(), usedforsecurity=False).hexdigest()
    return ident


def snapshot_scheduled_table(
    conn: Any,
    table: SourceTable,
    snapshot: BinaryIO,
    *,
    max_rows: int,
    max_snapshot_bytes: int,
    snapshot_bytes_used: int,
    include_nulls: bool = False,
) -> tuple[SnapshotRange, int]:
    """Validate key identities and spool bounded, normalized rows for the scheduled writer."""
    names = [column for column, _ in table.columns]
    order = (" order by " + ", ".join(f'"{key}"' for key in table.key)) if table.key else ""
    start = snapshot.tell()
    written = 0
    row_count = 0
    seen_ids: set[str] = set()
    cur = conn.cursor(name=f"validate_{table.name}"[:60])
    cur.itersize = BATCH
    try:
        cur.execute(f"select * from {table.source}{order}")  # noqa: S608 - mapping is repository configuration
        for values in cur:
            row_count += 1
            if row_count > max_rows:
                raise SnapshotValidationError("source exceeds the configured row limit")
            row = dict(zip(names, values, strict=True))
            if any(
                row[key] is None or (isinstance(row[key], str) and not row[key].strip())
                for key in table.key
            ):
                raise SnapshotValidationError("key contains a null or blank component")
            ident = external_id(row, table.key, {})
            if ident in seen_ids:
                raise SnapshotValidationError("duplicate final record identity")
            seen_ids.add(ident)
            try:
                cells = []
                for index, name in enumerate(names):
                    converted = cell(row[name], table.types[name])
                    if include_nulls or converted is not None:
                        cells.append([index, converted])
                encoded = (
                    json.dumps([ident, cells], separators=(",", ":"), ensure_ascii=False) + "\n"
                ).encode()
            except (TypeError, ValueError):
                raise SnapshotValidationError("source row cannot be snapshotted") from None
            if snapshot_bytes_used + written + len(encoded) > max_snapshot_bytes:
                raise SnapshotValidationError(
                    "validated snapshot exceeds the configured byte limit"
                )
            if snapshot.write(encoded) != len(encoded):
                raise OSError("short write to scheduled snapshot")
            written += len(encoded)
    finally:
        cur.close()
    table.rows = row_count
    return SnapshotRange(start, written), written


def read_staged_snapshot(
    table: SourceTable,
    ids: dict[str, str],
    snapshot: BinaryIO,
    snapshot_range: SnapshotRange,
    max_record_bytes: int,
) -> list[dict[str, Any]]:
    """Decode one fully staged table, retaining explicit nulls for full-row replacement."""
    names = [column for column, _ in table.columns]
    rows: list[dict[str, Any]] = []
    remaining = snapshot_range.size
    snapshot.seek(snapshot_range.offset)
    while remaining:
        line = snapshot.readline()
        if not line or len(line) > remaining:
            raise SnapshotValidationError("validated joint snapshot is incomplete")
        remaining -= len(line)
        try:
            ident, indexed_cells = json.loads(line)
            cells = {ids[names[index]]: value for index, value in indexed_cells}
        except (IndexError, KeyError, TypeError, ValueError):
            raise SnapshotValidationError("validated joint snapshot is invalid") from None
        if len(cells) != len(names):
            raise SnapshotValidationError("validated joint snapshot row is incomplete")
        if record_size(cells) > max_record_bytes:
            raise SnapshotValidationError("joint snapshot row exceeds the record byte limit")
        rows.append({"external_id": ident, "values": cells})
    if remaining:
        raise SnapshotValidationError("validated joint snapshot has trailing bytes")
    return rows


def load_scheduled_snapshot(
    api: Api,
    table: SourceTable,
    table_id: str,
    ids: dict[str, str],
    res: Result,
    max_record_bytes: int,
    snapshot: BinaryIO,
    snapshot_range: SnapshotRange,
) -> set[str]:
    """Write only the rows captured and validated before any scheduled destination mutation."""
    names = [column for column, _ in table.columns]
    current: set[str] = set()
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
            if exc.code in STOP_CODES or exc.status in (401, 403):
                res.stop = "quota" if exc.code == "QUOTA_EXCEEDED" else f"error {exc.code}"
                res.first_error = res.first_error or exc.code
                return False
            res.failed += len(batch)
            res.first_error = res.first_error or exc.code
            batch.clear()
            return True
        quota = [failure for failure in out["failed"] if failure["code"] == "QUOTA_EXCEEDED"]
        other = [failure for failure in out["failed"] if failure["code"] != "QUOTA_EXCEEDED"]
        res.created += out["created"]
        res.updated += out.get("updated", 0)
        res.failed += len(other)
        res.unchanged += len(batch) - out["created"] - out.get("updated", 0) - len(out["failed"])
        if other:
            res.first_error = res.first_error or other[0]["code"]
        batch.clear()
        if quota:
            res.stop = "quota"
            return False
        return True

    remaining = snapshot_range.size
    stopped = False
    snapshot.seek(snapshot_range.offset)
    while remaining:
        line = snapshot.readline()
        if not line or len(line) > remaining:
            raise ValueError("validated scheduled snapshot is incomplete")
        remaining -= len(line)
        try:
            ident, indexed_cells = json.loads(line)
            cells = {ids[names[index]]: value for index, value in indexed_cells}
        except (IndexError, KeyError, TypeError, ValueError):
            raise ValueError("validated scheduled snapshot is invalid") from None
        current.add(ident)
        if record_size(cells) > max_record_bytes:
            res.too_large += 1
            continue
        batch.append({"external_id": ident, "values": cells})
        if len(batch) == BATCH and not flush():
            stopped = True
            break
    if not stopped and not flush():
        stopped = True
    res.not_written = max(table.rows - res.accounted(), 0)
    if res.not_written and not res.stop:
        res.stop = "source changed during the run"
    return current


def record_size(values: dict[str, Any]) -> int:
    """Bytes the server counts against TABLES_MAX_RECORD_BYTES (app/services/virtual_tables/quotas.py)."""
    return len(json.dumps(values, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))


def ensure_table(
    api: Api, label: str, table: SourceTable, *, create: bool = True
) -> tuple[str, dict[str, str]]:
    """Find the virtual table by name or create it; return (table id, {source column: column id})."""
    found = api.call("GET", "/tables?" + urllib.parse.urlencode({"q": label, "limit": 100}))
    match = next((t for t in found["items"] if t["name"] == label), None)
    if match is None:
        if not create:
            raise ApiError(0, "TABLE_MISSING", f"existing snapshot table {label!r} was not found")
        created = api.call(
            "POST",
            "/tables",
            {
                "name": label,
                "description": f"Imported from {table.origin}",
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


def load(
    api: Api,
    conn,
    table: SourceTable,
    table_id: str,
    ids: dict[str, str],
    res: Result,
    max_record_bytes: int,
) -> set[str]:
    """Stream the source table into the virtual table; return the external id of every source row."""
    names = [c for c, _ in table.columns]
    order = (" order by " + ", ".join(f'"{k}"' for k in table.key)) if table.key else ""
    cur = conn.cursor(name=f"imp_{table.name}"[:60])
    cur.itersize = BATCH
    cur.execute(f"select * from {table.source}{order}")  # noqa: S608 - identifiers and order come from the repo's dashboard_tables.yaml, not user input
    seen: dict[str, int] = {}
    current: set[str] = set()
    batch: list[dict[str, Any]] = []

    def flush() -> bool:
        """Send the batch; False when the run must stop (quota, or a refused token)."""
        if not batch:
            return True
        try:
            out = api.call(
                "POST",
                f"/tables/{table_id}/records/batch",
                {"records": batch, "update_existing": True},
            )
        except ApiError as exc:
            if exc.code in STOP_CODES or exc.status in (401, 403):
                res.stop = "quota" if exc.code == "QUOTA_EXCEEDED" else f"error {exc.code}"
                res.first_error = res.first_error or exc.code
                return False  # this batch and the unread rest are counted as not written
            res.failed += len(batch)
            res.first_error = res.first_error or exc.code
            batch.clear()
            return True
        quota = [f for f in out["failed"] if f["code"] == "QUOTA_EXCEEDED"]
        other = [f for f in out["failed"] if f["code"] != "QUOTA_EXCEEDED"]
        res.created += out["created"]
        res.updated += out.get("updated", 0)
        res.failed += len(other)
        res.unchanged += len(batch) - out["created"] - out.get("updated", 0) - len(out["failed"])
        if other:
            res.first_error = res.first_error or other[0]["code"]
        batch.clear()
        if quota:
            res.stop = "quota"
            return False
        return True

    stopped = False
    for values in cur:
        row = dict(zip(names, values, strict=True))
        cells = {}
        for name in names:
            value = cell(row[name], table.types[name])
            if value is not None:
                cells[ids[name]] = value
        ext = external_id(row, table.key, seen)
        current.add(ext)
        if record_size(cells) > max_record_bytes:
            res.too_large += 1
            if len(res.too_large_keys) < SAMPLE_KEYS:
                res.too_large_keys.append(ext)
            continue
        batch.append({"external_id": ext, "values": cells})
        if len(batch) == BATCH and not flush():
            stopped = True
            break
    if not stopped and not flush():
        stopped = True
    cur.close()
    res.not_written = max(table.rows - res.accounted(), 0)
    if res.not_written and not res.stop:
        res.stop = "source changed during the run"
    return current


def prune(api: Api, table_id: str, current: set[str], res: Result) -> None:
    """Replace mode: delete records whose source row is gone (changed rows arrive under a new hash)."""
    stale: list[dict[str, Any]] = []
    skip = 0
    while True:
        page = api.call("GET", f"/tables/{table_id}/records?limit=100&skip={skip}")
        stale += [r for r in page["items"] if r["external_id"] not in current]
        skip += 100
        if not page["has_more"]:
            break
        if skip > MAX_REPLACE_ROWS:
            res.stop = "prune incomplete: table holds more than 10,000 records"
            res.errored = True
            break
    for record in stale:
        api.call(
            "DELETE",
            f"/tables/{table_id}/records/{record['id']}?expected_revision={record['revision']}",
        )
        res.pruned += 1


def env_int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--yaml", type=Path, default=DEFAULT_YAML)
    parser.add_argument("--only", help="import just this source table")
    parser.add_argument(
        "--keyed-only",
        action="store_true",
        help="scheduled mode: import only supported entries with explicit keys",
    )
    parser.add_argument(
        "--max-rows",
        type=int,
        default=env_int("TABLES_MAX_RECORDS_PER_TABLE", DEFAULT_MAX_ROWS),
        help="skip a table with more rows (env TABLES_MAX_RECORDS_PER_TABLE; default %(default)s)",
    )
    parser.add_argument(
        "--max-storage-bytes",
        type=int,
        default=env_int("TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION", DEFAULT_MAX_STORAGE_BYTES),
        help="skip a table once the estimated JSON total would pass this "
        "(env TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION; default %(default)s)",
    )
    parser.add_argument(
        "--max-record-bytes",
        type=int,
        default=env_int("TABLES_MAX_RECORD_BYTES", DEFAULT_MAX_RECORD_BYTES),
        help="do not send a record whose JSON is larger (env TABLES_MAX_RECORD_BYTES; default %(default)s)",
    )
    parser.add_argument(
        "--max-agg-rows",
        type=int,
        default=DEFAULT_MAX_AGG_ROWS,
        help="skip a query: aggregate that returns more rows (default %(default)s)",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="plan from the source only; no API calls"
    )
    args = parser.parse_args()

    source_url = os.environ.get("SOURCE_DATABASE_URL")
    api_url, token = os.environ.get("BETTYOS_API_URL"), os.environ.get("BETTYOS_TOKEN")
    if not source_url or (not args.dry_run and not (api_url and token)):
        sys.exit(
            "Set SOURCE_DATABASE_URL, and BETTYOS_API_URL and BETTYOS_TOKEN (not for --dry-run)."
        )

    config = yaml.safe_load(args.yaml.read_text())
    if args.keyed_only and (
        not isinstance(config, dict)
        or not isinstance(config.get("prefix"), str)
        or not isinstance(config.get("tables"), list)
    ):
        sys.exit("scheduled import refused: unsupported dashboard table configuration")

    prefix, max_rows = config["prefix"], args.max_rows
    budget, planned = args.max_storage_bytes, 0
    entries = config["tables"]
    if args.keyed_only:
        if any(
            not isinstance(entry, dict)
            or not isinstance(entry.get("name"), str)
            or not entry["name"].strip()
            or (
                "query" in entry
                and (not isinstance(entry["query"], str) or not entry["query"].strip())
            )
            for entry in entries
        ):
            sys.exit("scheduled import refused: unsupported dashboard table entry")
        names = [entry["name"] for entry in entries]
        if len(set(names)) != len(names):
            sys.exit("scheduled import refused: duplicate dashboard table names")
        unsupported_modes = [
            entry["name"] for entry in entries if "mode" in entry and entry["mode"] != "replace"
        ]
        if unsupported_modes:
            sys.exit(
                "scheduled import refused: unsupported mode for " + ", ".join(unsupported_modes)
            )
        excluded = [entry["name"] for entry in entries if entry.get("mode") == "replace"]
        entries = [entry for entry in entries if entry.get("mode") != "replace"]
        if excluded:
            print(
                "scheduled import excluded replace-mode tables: " + ", ".join(excluded),
                flush=True,
            )
    if args.keyed_only and args.only is not None and not args.only.strip():
        sys.exit("scheduled import refused: --only must name a nonempty table")
    if args.only:
        entries = [e for e in entries if e["name"] == args.only]
        if args.keyed_only and not entries:
            sys.exit(f"scheduled import refused: no keyed table selected for --only {args.only!r}")
    selected_joint_names = {entry["name"] for entry in entries} & BETTY_DDSS_SNAPSHOT_TABLES
    if selected_joint_names and selected_joint_names != BETTY_DDSS_SNAPSHOT_TABLES:
        sys.exit("joint DDSS import refused: all seven related tables must be selected together")
    if args.keyed_only:
        invalid_keys = [
            entry["name"]
            for entry in entries
            if not isinstance(entry.get("key"), list)
            or not entry["key"]
            or any(not isinstance(key, str) or not key.strip() for key in entry["key"])
            or len(set(entry["key"])) != len(entry["key"])
        ]
        if invalid_keys:
            sys.exit(
                "scheduled import refused: missing or unsupported key for "
                + ", ".join(invalid_keys)
            )
        if not entries:
            sys.exit("scheduled import refused: keyed table selection is empty")
    api = None if args.dry_run else Api(api_url, token)

    conn = psycopg2.connect(source_url, options="-c default_transaction_read_only=on")
    conn.set_session(readonly=True)
    scheduled_tables: dict[str, SourceTable] = {}
    scheduled_snapshots: dict[str, SnapshotRange] = {}
    scheduled_snapshot_file = (
        tempfile.TemporaryFile(mode="w+b")  # noqa: SIM115 - conditional lifetime, closed explicitly
        if args.keyed_only or selected_joint_names
        else None
    )
    snapshot_bytes_used = 0
    joint_tables: dict[str, SourceTable] = {}
    joint_snapshots: dict[str, SnapshotRange] = {}
    joint_est_bytes = 0
    if args.keyed_only:
        preflight_bytes = 0
        preflight_error = ""
        for entry in entries:
            name = entry["name"]
            label = prefix + name
            if len(label) > MAX_LABEL:
                preflight_error = f"{name}: name over {MAX_LABEL} characters"
                break
            try:
                with conn.cursor() as cur:
                    if "query" in entry:
                        table = describe_query(cur, name, entry["query"], entry["key"])
                    else:
                        table = describe(cur, name, entry["key"])
                    if table is not None:
                        classify(cur, table)
            except (psycopg2.Error, ValueError):
                conn.rollback()
                preflight_error = f"{name}: scheduled source preflight failed"
                break
            conn.commit()
            if table is None:
                preflight_error = f"{name}: source table not found or query has no columns"
                break
            missing_key = [key for key in table.key if key not in dict(table.columns)]
            if missing_key:
                preflight_error = f"{name}: key columns not found: {missing_key}"
            elif table.query and table.rows > args.max_agg_rows:
                preflight_error = (
                    f"{name}: aggregate returns {table.rows} rows > {args.max_agg_rows}"
                )
            elif len(table.columns) > MAX_COLUMNS:
                preflight_error = f"{name}: {len(table.columns)} columns > {MAX_COLUMNS}"
            elif table.rows > max_rows:
                preflight_error = f"{name}: {table.rows} rows > {max_rows} per table"
            elif preflight_bytes + table.est_bytes > budget:
                preflight_error = f"{name}: estimated total would pass {mb(budget)} storage"
            if preflight_error:
                break
            if scheduled_snapshot_file is None:
                preflight_error = "scheduled snapshot file is unavailable"
                break
            try:
                snapshot_range, snapshot_size = snapshot_scheduled_table(
                    conn,
                    table,
                    scheduled_snapshot_file,
                    max_rows=(min(max_rows, args.max_agg_rows) if table.query else max_rows),
                    max_snapshot_bytes=budget,
                    snapshot_bytes_used=snapshot_bytes_used,
                    include_nulls=name in BETTY_DDSS_SNAPSHOT_TABLES,
                )
                conn.commit()
            except SnapshotValidationError as exc:
                conn.rollback()
                preflight_error = f"{name}: {exc}"
                break
            except (OSError, OverflowError, psycopg2.Error, TypeError, ValueError):
                conn.rollback()
                preflight_error = f"{name}: scheduled source validation failed"
                break
            scheduled_snapshots[name] = snapshot_range
            snapshot_bytes_used += snapshot_size
            preflight_bytes += table.est_bytes
            scheduled_tables[name] = table

        if not preflight_error:
            try:
                if scheduled_snapshot_file is not None:
                    scheduled_snapshot_file.flush()
            except (OSError, ValueError):
                preflight_error = "scheduled snapshot could not be finalized"
        if preflight_error:
            conn.close()
            if scheduled_snapshot_file is not None:
                scheduled_snapshot_file.close()
            print(
                f"scheduled import refused before destination writes: {preflight_error}",
                file=sys.stderr,
                flush=True,
            )
            return 1

    if selected_joint_names and not args.keyed_only:
        preflight_error = ""
        for name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
            entry = next(e for e in entries if e["name"] == name)
            label = prefix + name
            if len(label) > MAX_LABEL:
                preflight_error = f"{name}: name over {MAX_LABEL} characters"
                break
            try:
                with conn.cursor() as cur:
                    table = describe_query(cur, name, entry["query"], entry["key"])
                    if table is not None:
                        classify(cur, table)
            except (psycopg2.Error, ValueError):
                conn.rollback()
                preflight_error = f"{name}: joint source preflight failed"
                break
            conn.commit()
            if table is None:
                preflight_error = f"{name}: source query has no columns"
                break
            missing_key = [key for key in table.key if key not in dict(table.columns)]
            if missing_key:
                preflight_error = f"{name}: key columns not found: {missing_key}"
            elif table.rows > args.max_agg_rows or table.rows > max_rows:
                preflight_error = f"{name}: source exceeds the configured aggregate row limit"
            elif len(table.columns) > MAX_COLUMNS:
                preflight_error = f"{name}: source exceeds the column limit"
            elif joint_est_bytes + table.est_bytes > budget:
                preflight_error = "joint source snapshot exceeds the configured storage budget"
            if preflight_error:
                break
            if scheduled_snapshot_file is None:
                preflight_error = "joint snapshot staging file is unavailable"
                break
            try:
                snapshot_range, snapshot_size = snapshot_scheduled_table(
                    conn,
                    table,
                    scheduled_snapshot_file,
                    max_rows=min(max_rows, args.max_agg_rows),
                    max_snapshot_bytes=budget,
                    snapshot_bytes_used=snapshot_bytes_used,
                    include_nulls=True,
                )
                conn.commit()
            except SnapshotValidationError as exc:
                conn.rollback()
                preflight_error = f"{name}: {exc}"
                break
            except (OSError, OverflowError, psycopg2.Error, TypeError, ValueError):
                conn.rollback()
                preflight_error = f"{name}: joint source validation failed"
                break
            joint_tables[name] = table
            joint_snapshots[name] = snapshot_range
            snapshot_bytes_used += snapshot_size
            joint_est_bytes += table.est_bytes
        if not preflight_error:
            try:
                scheduled_snapshot_file.flush()
            except (OSError, ValueError):
                preflight_error = "joint snapshot could not be finalized"
        if preflight_error:
            conn.close()
            if scheduled_snapshot_file is not None:
                scheduled_snapshot_file.close()
            print(
                f"joint DDSS import refused before destination writes: {preflight_error}",
                file=sys.stderr,
                flush=True,
            )
            return 1

    if selected_joint_names and args.keyed_only:
        joint_tables = {name: scheduled_tables[name] for name in BETTY_DDSS_SNAPSHOT_TABLES}
        joint_snapshots = {name: scheduled_snapshots[name] for name in BETTY_DDSS_SNAPSHOT_TABLES}
        joint_est_bytes = sum(table.est_bytes for table in joint_tables.values())

    results: list[Result] = []
    joint_processed = False
    for entry in entries:
        name = entry["name"]
        label = prefix + name
        replace = entry.get("mode") == "replace"
        if name in BETTY_DDSS_SNAPSHOT_TABLES:
            if joint_processed:
                continue
            joint_processed = True
            if planned + joint_est_bytes > budget:
                for joint_name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
                    table = joint_tables[joint_name]
                    res = Result(joint_name, source_rows=table.rows, est_bytes=table.est_bytes)
                    res.skip = "joint snapshot exceeds the configured storage budget"
                    results.append(res)
                    print(res.line(), flush=True)
                continue
            planned += joint_est_bytes
            if api is None:
                for joint_name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
                    table = joint_tables[joint_name]
                    print(
                        f"{joint_name}: query source={table.rows} columns={len(table.columns)} "
                        f"joint-snapshot est_json={mb(table.est_bytes)} "
                        f"(running {mb(planned)}) would reconcile",
                        flush=True,
                    )
                    results.append(
                        Result(joint_name, source_rows=table.rows, est_bytes=table.est_bytes)
                    )
                continue
            try:
                snapshots_for_api = []
                for joint_name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
                    table = joint_tables[joint_name]
                    table_id, ids = ensure_table(api, prefix + joint_name, table, create=False)
                    records = read_staged_snapshot(
                        table,
                        ids,
                        require_joint_snapshot_file(scheduled_snapshot_file),
                        joint_snapshots[joint_name],
                        args.max_record_bytes,
                    )
                    snapshots_for_api.append(
                        {
                            "name": joint_name,
                            "table_id": table_id,
                            "columns": [ids[column] for column, _ in table.columns],
                            "records": records,
                        }
                    )
                outcome = api.call(
                    "POST",
                    BETTY_DDSS_SNAPSHOT_ENDPOINT,
                    {"tables": snapshots_for_api},
                )
                table_results = {item["name"]: item for item in outcome["tables"]}
                validate_joint_snapshot_response(table_results)
            except (
                ApiError,
                OSError,
                SnapshotValidationError,
                KeyError,
                TypeError,
                ValueError,
            ) as exc:
                error = (
                    "joint reconciliation outcome is uncertain; check the destination before retrying"
                    if not isinstance(exc, ApiError) or exc.status >= 500
                    else f"joint snapshot rejected ({exc.code})"
                )
                print(f"joint DDSS import failed: {error}", file=sys.stderr, flush=True)
                for joint_name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
                    table = joint_tables[joint_name]
                    res = Result(joint_name, source_rows=table.rows, est_bytes=table.est_bytes)
                    res.errored = True
                    res.stop = error
                    res.not_written = table.rows
                    results.append(res)
                    print(res.line(), file=sys.stderr, flush=True)
                continue
            for joint_name in sorted(BETTY_DDSS_SNAPSHOT_TABLES):
                table = joint_tables[joint_name]
                imported = table_results[joint_name]
                res = Result(joint_name, source_rows=table.rows, est_bytes=table.est_bytes)
                res.created = imported["created"]
                res.updated = imported["updated"]
                res.unchanged = imported["unchanged"]
                res.pruned = imported["deleted"]
                results.append(res)
                print(res.line(), flush=True)
            continue

        res = Result(name)
        results.append(res)
        if args.keyed_only:
            table = scheduled_tables[name]
        else:
            try:
                with conn.cursor() as cur:
                    if entry.get("query"):
                        table = describe_query(cur, name, entry["query"], entry.get("key") or [])
                    else:
                        table = describe(cur, name, [] if replace else entry.get("key") or [])
                    if table is not None:
                        classify(cur, table)
            except (psycopg2.Error, ValueError) as exc:
                # One bad entry (a wrong column, a refused query) must not stop the others: roll back
                # its short transaction, report it, and let the run exit 1 at the end.
                conn.rollback()
                res.skip = f"FAILED: {str(exc).strip().splitlines()[0]}"
                res.errored = True
                print(res.line(), flush=True)
                continue
            conn.commit()  # a short transaction per step: none stays open while the API is slow
        if table is None:
            res.skip = f"not found in {SCHEMA}"
            print(res.line(), flush=True)
            continue
        res.source_rows = table.rows
        missing_key = [k for k in table.key if k not in dict(table.columns)]
        if len(label) > MAX_LABEL:
            res.skip = f"name over {MAX_LABEL} characters"
        elif table.query and (replace or not table.key):
            res.skip = "query: entry needs key: (and no mode: replace)"
        elif table.query and table.rows > args.max_agg_rows:
            res.skip = (
                f"aggregate returns {table.rows} rows > {args.max_agg_rows}: group it coarser"
            )
        elif not replace and not table.key:
            res.skip = "entry has neither key nor mode: replace"
        elif missing_key:
            res.skip = f"key columns not found: {missing_key}"
        elif len(table.columns) > MAX_COLUMNS:
            res.skip = f"{len(table.columns)} columns > {MAX_COLUMNS}"
        elif table.rows > max_rows:
            res.skip = f"{table.rows} rows > {max_rows} per table"
        elif replace and table.rows > MAX_REPLACE_ROWS:
            res.skip = f"FAILED: replace mode holds at most {MAX_REPLACE_ROWS} rows, source has {table.rows}; give it a key: in the YAML"
            res.errored = True  # nothing is written for this table, and the run exits 1
        elif planned + table.est_bytes > budget:
            res.skip = f"estimated total would pass {mb(budget)} storage"
        res.est_bytes = table.est_bytes
        if res.skip:
            print(res.line(), flush=True)
            continue
        planned += table.est_bytes
        if api is None:
            mode = "replace" if replace else f"key={table.key}"
            kind = "query " if table.query else ""
            print(
                f"{name}: {kind}source={table.rows} columns={len(table.columns)} {mode} "
                f"est_json={mb(table.est_bytes)} (running {mb(planned)}) would import",
                flush=True,
            )
            continue
        print(
            f"{name}: writing {table.rows} rows, est_json={mb(table.est_bytes)} (running {mb(planned)})",
            flush=True,
        )
        try:
            table_id, ids = ensure_table(api, label, table)
            if args.keyed_only:
                if scheduled_snapshot_file is None:
                    raise ValueError("scheduled snapshot file is unavailable")
                current = load_scheduled_snapshot(
                    api,
                    table,
                    table_id,
                    ids,
                    res,
                    args.max_record_bytes,
                    scheduled_snapshot_file,
                    scheduled_snapshots[name],
                )
            else:
                current = load(api, conn, table, table_id, ids, res, args.max_record_bytes)
            if replace and not res.stop:
                prune(api, table_id, current, res)
        except ApiError as exc:
            res.stop = f"error {exc}"
            res.errored = True
            res.not_written = max(table.rows - res.accounted(), 0)
        finally:
            conn.commit()
        print(res.line(), flush=True)
    conn.close()
    if scheduled_snapshot_file is not None:
        scheduled_snapshot_file.close()

    total = Result("total")
    for r in results:
        for fld in (
            "source_rows",
            "created",
            "updated",
            "unchanged",
            "failed",
            "too_large",
            "not_written",
            "pruned",
        ):
            setattr(total, fld, getattr(total, fld) + getattr(r, fld))
    skipped = sum(r.skipped for r in results)
    quota = sum(r.not_written for r in results if r.stop == "quota")
    other_stop = total.not_written - quota
    unaccounted = total.source_rows - sum(r.accounted() for r in results)
    print(
        f"\nTables: {sum(1 for r in results if not r.skip)} started, {sum(1 for r in results if r.skip)} skipped. "
        f"est_json_total={mb(planned)} of {mb(budget)}\n"
        f"Rows: source={total.source_rows} = written {total.created + total.updated} "
        f"(created={total.created} updated={total.updated}) + unchanged {total.unchanged} + failed {total.failed} "
        f"+ too_large {total.too_large} + skipped {skipped} + not written (quota) {quota} "
        f"+ not written (error) {other_stop}; unaccounted={unaccounted}; pruned={total.pruned}"
    )
    clean = not (
        total.failed
        or total.too_large
        or total.not_written
        or unaccounted
        or any(r.errored for r in results)
    )
    return 0 if clean else 1


if __name__ == "__main__":
    raise SystemExit(main())
