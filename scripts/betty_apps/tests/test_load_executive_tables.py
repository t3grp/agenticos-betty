"""Tests for load_executive_tables.py.

The source is a throwaway Postgres 16 started from the local binaries (initdb/pg_ctl) with a made-up
betty_workforce schema. The destination is an in-process HTTP fake of the AgenticOS Tables routes the importer
and the preflight call; it is seeded with records shaped like the full import's (scope keyed by country_code,
insight stream keyed by the importer's own content hash). Every call is recorded. The bindings are checked against
the real backend BindingRequest schema. No production host or secret is touched.

Run: devbox with-postgres bash scripts/betty_apps/run_checks.sh   (see README)
"""

from __future__ import annotations

import importlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import uuid
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import ModuleType
from typing import Any

import psycopg2
import pytest
import yaml

HERE = Path(__file__).resolve().parent
APPS = HERE.parent
REPO = APPS.parent.parent
WRAPPER = APPS / "load_executive_tables.py"
YAML = APPS / "executive_tables.yaml"
BINDINGS = APPS / "executive_bindings.json"
BACKEND = REPO / "backend"
FRONTEND_SOURCE = REPO / "frontend" / "src" / "lib" / "betty" / "tables-source.ts"

spec = importlib.util.spec_from_file_location("load_executive_tables", WRAPPER)
wrapper = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(wrapper)

SCOPE = "dashboard_workforce_scope_rollup"
INSIGHT = "insight_card_stream"
SCOPE_TABLE = wrapper.PREFIX + SCOPE
INSIGHT_TABLE = wrapper.PREFIX + INSIGHT
SCOPE_COLUMNS = [
    "country_code",
    "country",
    "default_scope_mode",
    "scope_basis",
    "source_headcount",
    "scoped_headcount",
    "excluded_headcount",
    "refreshed_at",
]
INSIGHT_COLUMNS = [
    "insight_card_id",
    "headline",
    "evidence_summary",
    "recommended_action",
    "confidence_label",
    "validation_status",
    "rbac_scope",
    "why_paths",
    "country_scope",
    "severity_score",
    "owner_email",
]
SCOPE_EXTRA = ["internal_note"]  # in the source, never sent to the page
SCOPE_ROWS = [
    (
        "SG",
        "Singapore",
        "scoped",
        "fixture SG basis",
        300,
        250,
        50,
        "2026-11-08T00:00:00Z",
        "not for the page",
    ),
    (
        "MY",
        "Malaysia",
        "scoped",
        "fixture MY basis",
        200,
        150,
        50,
        "2026-11-08T00:00:00Z",
        "not for the page",
    ),
]
INSIGHT_ROWS = [
    (
        "c1",
        "Fixture SG card",
        "e1",
        "a1",
        "high",
        "validated",
        "org",
        "p1",
        "SG",
        80,
        "fixture@example.invalid",
    ),
    (
        "c2",
        "Fixture SEA card",
        "e2",
        "a2",
        "medium",
        "validated",
        "org",
        "p2",
        "SEA",
        90,
        "fixture@example.invalid",
    ),
    (
        "c3",
        "Fixture MY card",
        "e3",
        "a3",
        "high",
        "validated",
        "org",
        "p3",
        "MY",
        99,
        "fixture@example.invalid",
    ),
    (
        "c4",
        "Fixture SG tie",
        "e4",
        "a4",
        "low",
        "draft",
        "org",
        "p4",
        "SG",
        80,
        "fixture@example.invalid",
    ),
]
SCHEMA_SQL = """
create schema betty_workforce;
create table betty_workforce.dashboard_workforce_scope_rollup (
  country_code text primary key, country text, default_scope_mode text, scope_basis text,
  source_headcount int, scoped_headcount int, excluded_headcount int, refreshed_at timestamptz,
  internal_note text);
create table betty_workforce.insight_card_stream (
  insight_card_id text primary key, headline text, evidence_summary text, recommended_action text,
  confidence_label text, validation_status text, rbac_scope text, why_paths text,
  country_scope text, severity_score int, owner_email text);
"""


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def required_postgres(message: str) -> None:
    """Skip locally when Postgres is absent; fail when BETTY_APPS_REQUIRE_PG is set (the checked run sets it)."""
    if os.environ.get("BETTY_APPS_REQUIRE_PG"):
        pytest.fail(message)
    pytest.skip(message)


@pytest.fixture(scope="session")
def pg_base_url() -> Iterator[str]:
    initdb, pg_ctl = shutil.which("initdb"), shutil.which("pg_ctl")
    if initdb is None or pg_ctl is None:
        required_postgres("Postgres binaries (initdb, pg_ctl) not on PATH")
    root = tempfile.mkdtemp(prefix="betty-apps-pg-", dir="/tmp")
    data, port = os.path.join(root, "data"), free_port()
    subprocess.run(
        [initdb, "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8"],
        check=True,
        capture_output=True,
    )
    subprocess.run(
        [
            pg_ctl,
            "-D",
            data,
            "-o",
            f"-p {port} -k {root} -c listen_addresses=127.0.0.1 -c fsync=off",
            "-l",
            os.path.join(root, "pg.log"),
            "-w",
            "start",
        ],
        check=True,
        capture_output=True,
    )
    yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    subprocess.run(
        [pg_ctl, "-D", data, "-m", "fast", "stop"], capture_output=True, check=False
    )
    shutil.rmtree(root, ignore_errors=True)


@pytest.fixture()
def source_url(pg_base_url: str) -> str:
    """A freshly seeded betty_workforce schema for each test."""
    conn = psycopg2.connect(pg_base_url)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute("drop schema if exists betty_workforce cascade")
        cur.execute(SCHEMA_SQL)
        cur.executemany(
            "insert into betty_workforce.dashboard_workforce_scope_rollup values (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            SCOPE_ROWS,
        )
        cur.executemany(
            "insert into betty_workforce.insight_card_stream values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            INSIGHT_ROWS,
        )
    conn.close()
    return pg_base_url


def add_source_rows(source_url: str, count: int) -> None:
    conn = psycopg2.connect(source_url)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(
            "insert into betty_workforce.dashboard_workforce_scope_rollup "
            "select 'C' || lpad(g::text, 5, '0'), 'bulk', 'scoped', 'bulk', 1, 1, 0, now(), 'n' "
            "from generate_series(1, %s) g",
            (count,),
        )
    conn.close()


class FakeTables:
    """The AgenticOS Tables routes the importer and the preflight call, held in memory."""

    def __init__(self) -> None:
        self.tables: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, str, Any]] = []
        self.lock = threading.Lock()
        self.next_record = 0

    def add_table(self, name: str, labels: list[str], visibility: str = "org") -> str:
        table_id = str(uuid.uuid5(uuid.NAMESPACE_URL, name))
        columns = [
            {"id": f"{table_id}:{label}", "label": label, "archived": False}
            for label in labels
        ]
        self.tables[table_id] = {
            "id": table_id,
            "name": name,
            "visibility": visibility,
            "archived_at": None,
            "columns": columns,
            "records": {},
        }
        return table_id

    def col(self, table_id: str, label: str) -> str:
        return f"{table_id}:{label}"

    def add_record(
        self, table_id: str, external_id: str, values: dict[str, Any]
    ) -> dict[str, Any]:
        table = self.tables[table_id]
        cells = {self.col(table_id, label): value for label, value in values.items()}
        self.next_record += 1
        record = {"id": f"rec-{self.next_record}", "values": cells, "revision": 1}
        table["records"][external_id] = record
        return record

    def writes(self) -> list[tuple[str, str, Any]]:
        return [call for call in self.calls if call[0] != "GET"]

    def handle(
        self, method: str, path: str, query: dict[str, str], body: Any
    ) -> tuple[int, Any]:
        base = "/api/v1/tables"
        self.calls.append((method, path, body))
        if path == base and method == "GET":
            needle = query.get("q", "")
            items = [
                self._summary(t) for t in self.tables.values() if needle in t["name"]
            ]
            return 200, {"items": items, "total": len(items)}
        if path == base and method == "POST":
            table_id = str(uuid.uuid4())
            labels = [c["label"] for c in body["columns"]]
            self.add_table(body["name"], labels, body.get("visibility", "private"))
            return 201, {"id": table_id}
        head, _, rest = path.removeprefix(base + "/").partition("/")
        table = self.tables.get(head)
        if table is None:
            return 404, {"error": {"code": "NOT_FOUND", "message": path}}
        if not rest and method == "GET":
            return 200, {**self._summary(table), "columns": table["columns"]}
        if rest == "records/batch" and method == "POST":
            return 200, self._batch(table, body)
        return 404, {"error": {"code": "NOT_FOUND", "message": path}}

    def _summary(self, table: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": table["id"],
            "name": table["name"],
            "visibility": table["visibility"],
            "archived_at": table["archived_at"],
            "record_count": len(table["records"]),
            "column_count": len(table["columns"]),
        }

    def _batch(self, table: dict[str, Any], body: Any) -> dict[str, Any]:
        created = updated = 0
        for item in body["records"]:
            existing = table["records"].get(item["external_id"])
            if existing is None:
                self.next_record += 1
                table["records"][item["external_id"]] = {
                    "id": f"rec-{self.next_record}",
                    "values": item["values"],
                    "revision": 1,
                }
                created += 1
            elif existing["values"] != item["values"]:
                existing["values"] = item["values"]
                existing["revision"] += 1
                updated += 1
        return {"created": created, "updated": updated, "failed": []}


class _Handler(BaseHTTPRequestHandler):
    fake: FakeTables

    def log_message(self, *_args: Any) -> None:
        return

    def _route(self, method: str) -> None:
        url = urllib.parse.urlsplit(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        with self.fake.lock:
            status, payload = self.fake.handle(
                method, url.path, dict(urllib.parse.parse_qsl(url.query)), body
            )
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        self._route("GET")

    def do_POST(self) -> None:
        self._route("POST")

    def do_DELETE(self) -> None:
        self._route("DELETE")


@pytest.fixture()
def api() -> Iterator[tuple[FakeTables, str]]:
    fake = FakeTables()
    handler = type("BoundHandler", (_Handler,), {"fake": fake})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield fake, f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


def seed_full_import(
    fake: FakeTables, *, scope: bool = True, insight: bool = True
) -> None:
    """Destination tables as the full importer leaves them: every source column, the importer's ids."""
    if scope:
        table = fake.add_table(SCOPE_TABLE, SCOPE_COLUMNS + SCOPE_EXTRA)
        for row in SCOPE_ROWS:
            values = dict(zip(SCOPE_COLUMNS + SCOPE_EXTRA, row, strict=True))
            values["refreshed_at"] = (
                "2026-11-01T00:00:00Z"  # stale, so a write must update it in place
            )
            fake.add_record(table, row[0], values)
    if insight:
        table = fake.add_table(INSIGHT_TABLE, INSIGHT_COLUMNS)
        importer = wrapper.load_importer()
        seen: dict[str, int] = {}
        for row in INSIGHT_ROWS:
            values = dict(zip(INSIGHT_COLUMNS, row, strict=True))
            ext = importer.external_id(
                values, [], seen
            )  # replace mode: a content hash, as the full import makes
            fake.add_record(table, ext, values)


def run_wrapper(
    mode: str, source_url: str, api_url: str | None
) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "SOURCE_DATABASE_URL": source_url}
    env.pop("BETTYOS_API_URL", None)
    env.pop("BETTYOS_TOKEN", None)
    if api_url:
        env["BETTYOS_API_URL"] = api_url
        env["BETTYOS_TOKEN"] = "test-token"
    return subprocess.run(
        [sys.executable, str(WRAPPER), mode],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )


def load_backend_artifact_schema() -> ModuleType:
    """The real backend binding schema, loaded without the package __init__ files.

    app/__init__.py reads the installed distribution's version, and app/schemas/__init__.py imports every schema
    module (some use Python 3.14 syntax). Both packages are registered by path so only artifact.py and the modules
    it imports run; the schema code itself is the backend's, unchanged.
    """
    for name, folder in (
        ("app", BACKEND / "app"),
        ("app.schemas", BACKEND / "app" / "schemas"),
    ):
        if name not in sys.modules:
            package = ModuleType(name)
            package.__path__ = [str(folder)]  # type: ignore[attr-defined]
            sys.modules[name] = package
    return importlib.import_module("app.schemas.artifact")


def bindings() -> dict[str, Any]:
    return json.loads(BINDINGS.read_text(encoding="utf-8"))


def test_config_reads_only_the_scope_rollup_with_the_manifest_columns() -> None:
    config = yaml.safe_load(YAML.read_text(encoding="utf-8"))
    assert config["prefix"] == wrapper.PREFIX
    assert [t["name"] for t in config["tables"]] == [SCOPE]
    entry = config["tables"][0]
    assert entry["key"] == ["country_code"]
    select = re.search(r"select (.*?) from", entry["query"], re.S)
    assert select is not None
    columns = {c.strip() for c in select.group(1).replace("\n", " ").split(",")}
    assert columns == set(SCOPE_COLUMNS)
    assert "internal_note" not in entry["query"]
    assert wrapper.required_labels(bindings())[SCOPE] == set(SCOPE_COLUMNS)


def test_bindings_validate_against_the_backend_binding_schema() -> None:
    artifact = load_backend_artifact_schema()
    manifest = bindings()["bindings"]
    assert len(manifest) <= 5
    for name, binding in manifest.items():
        request = artifact.BindingRequest.model_validate(
            binding
        )  # raises on any shape the backend refuses
        assert isinstance(request.fields, dict), name
        assert len(request.fields) <= 50
        assert request.limit is not None and request.limit <= 1000
        assert request.table == binding["table"]
    insight = artifact.BindingRequest.model_validate(manifest["insight_cards"])
    assert insight.filters[0].column == "country_scope"
    assert insight.filters[0].op == "in"
    assert insight.filters[0].value == ["SG", "SEA"]
    assert insight.sort is not None and insight.sort.by == "severity_score"


def test_binding_labels_are_the_ones_the_page_reads() -> None:
    source = FRONTEND_SOURCE.read_text(encoding="utf-8")
    for table, labels in wrapper.required_labels(bindings()).items():
        for label in labels:
            assert (
                f'"{label}"' in source
            ), f"{table}.{label} is not read by tables-source.ts"


def test_dry_run_reads_the_source_and_writes_nothing(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    before = {tid: dict(t["records"]) for tid, t in fake.tables.items()}
    result = run_wrapper("--dry-run", source_url, url)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "EXECUTIVE LOAD OK (dry run)" in result.stdout
    assert fake.writes() == []
    assert {tid: dict(t["records"]) for tid, t in fake.tables.items()} == before


def test_dry_run_exit_one_from_the_importer_is_accepted_only_for_planned_rows() -> None:
    planned = "Rows: source=2 = written 0 (created=0 updated=0) + unchanged 0 + failed 0 + too_large 0 + skipped 0 + not written (quota) 0 + not written (error) 0; unaccounted=2; pruned=0"
    assert wrapper.dry_run_exit_is_expected(planned)
    assert not wrapper.dry_run_exit_is_expected(
        planned.replace("unaccounted=2", "unaccounted=1")
    )
    assert not wrapper.dry_run_exit_is_expected(
        planned.replace("source=2", "source=0").replace(
            "unaccounted=2", "unaccounted=0"
        )
    )


def test_problems_flags_every_failure_shape() -> None:
    clean = "dashboard_workforce_scope_rollup: query source=2 columns=8 key=['country_code'] would import\nTables: 1 started, 0 skipped. est_json_total=0.0MB of 1.0MB\nRows: source=2 = written 2 (created=2 updated=0) + unchanged 0 + failed 0 + too_large 0 + skipped 0 + not written (quota) 0 + not written (error) 0; unaccounted=0; pruned=0"
    assert wrapper.problems(clean, 0, dry_run=False) == []
    assert wrapper.problems(
        clean.replace("unaccounted=0", "unaccounted=2"), 1, dry_run=False
    )
    assert wrapper.problems(clean.replace("0 skipped", "1 skipped"), 0, dry_run=False)
    assert wrapper.problems(
        clean.replace("dashboard_workforce_scope_rollup:", "other:"), 0, dry_run=False
    )
    over = clean.replace("source=2", "source=1001")
    assert any("ceiling" in p for p in wrapper.problems(over, 0, dry_run=False))
    assert wrapper.problems(
        clean + "\ndashboard_workforce_scope_rollup: FAILED: boom", 0, dry_run=False
    )


def test_write_twice_keeps_one_record_per_country_and_touches_no_other_table(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    scope_table = next(t for t in fake.tables.values() if t["name"] == SCOPE_TABLE)
    insight_table = next(t for t in fake.tables.values() if t["name"] == INSIGHT_TABLE)
    seeded_scope = {ext: rec["id"] for ext, rec in scope_table["records"].items()}
    insight_before = json.dumps(insight_table["records"], sort_keys=True)
    tables_before = set(fake.tables)

    first = run_wrapper("--write", source_url, url)
    assert first.returncode == 0, first.stdout + first.stderr
    second = run_wrapper("--write", source_url, url)
    assert second.returncode == 0, second.stdout + second.stderr

    assert set(fake.tables) == tables_before, "no table may be created"
    assert {
        ext: rec["id"] for ext, rec in scope_table["records"].items()
    } == seeded_scope, "same records, in place"
    assert len(scope_table["records"]) == len(SCOPE_ROWS), "no duplicates"
    assert scope_table["records"]["SG"]["values"][
        fake.col(scope_table["id"], "refreshed_at")
    ].startswith("2026-11-08T00:00:00")
    assert (
        scope_table["records"]["SG"]["revision"] == 2
    ), "updated once, unchanged on the rerun"
    assert (
        json.dumps(insight_table["records"], sort_keys=True) == insight_before
    ), "insight stream never written"
    for _method, path, body in fake.writes():
        assert path.startswith(
            f"/api/v1/tables/{scope_table['id']}/records/batch"
        ), path
        for record in body["records"]:
            labels = {
                next(c["label"] for c in scope_table["columns"] if c["id"] == cid)
                for cid in record["values"]
            }
            assert labels == set(SCOPE_COLUMNS), labels
            assert "internal_note" not in labels and "owner_email" not in labels


def test_write_creates_nothing_when_the_insight_table_is_missing(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake, insight=False)
    result = run_wrapper("--write", source_url, url)
    assert result.returncode == 1
    assert "not in AgenticOS Tables" in result.stderr
    assert fake.writes() == []


def test_write_creates_nothing_when_the_scope_table_is_missing(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake, scope=False)
    result = run_wrapper("--write", source_url, url)
    assert result.returncode == 1
    assert fake.writes() == []
    assert not any(t["name"] == SCOPE_TABLE for t in fake.tables.values())


def test_write_refuses_a_destination_that_is_not_org_visible(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    insight = next(t for t in fake.tables.values() if t["name"] == INSIGHT_TABLE)
    insight["visibility"] = "team"
    result = run_wrapper("--dry-run", source_url, url)
    assert result.returncode == 1
    assert "must be org" in result.stderr
    assert fake.writes() == []


def test_write_refuses_a_destination_missing_a_label_the_page_reads(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    insight = next(t for t in fake.tables.values() if t["name"] == INSIGHT_TABLE)
    insight["columns"] = [c for c in insight["columns"] if c["label"] != "why_paths"]
    result = run_wrapper("--write", source_url, url)
    assert result.returncode == 1
    assert "missing column labels" in result.stderr and "why_paths" in result.stderr
    assert fake.writes() == []


def test_write_refuses_an_oversize_destination_before_any_write(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    scope = next(t for t in fake.tables.values() if t["name"] == SCOPE_TABLE)
    for index in range(wrapper.CEILING + 1):
        fake.add_record(
            scope["id"], f"extra-{index}", {"country_code": f"extra-{index}"}
        )
    result = run_wrapper("--write", source_url, url)
    assert result.returncode == 1
    assert f"over the {wrapper.CEILING}-row ceiling" in result.stderr
    assert fake.writes() == []


def test_write_refuses_a_source_over_the_ceiling_and_writes_nothing(
    source_url: str, api: tuple[FakeTables, str]
) -> None:
    fake, url = api
    seed_full_import(fake)
    add_source_rows(source_url, wrapper.CEILING)  # 1002 rows with the fixture's two
    result = run_wrapper("--write", source_url, url)
    assert result.returncode == 1
    assert fake.writes() == []


def test_mode_is_required_and_the_api_is_required_in_both_modes(
    source_url: str,
) -> None:
    neither = subprocess.run(
        [sys.executable, str(WRAPPER)],
        capture_output=True,
        text=True,
        env={**os.environ, "SOURCE_DATABASE_URL": source_url},
        check=False,
    )
    assert neither.returncode == 2
    no_api = run_wrapper("--dry-run", source_url, None)
    assert no_api.returncode == 1 and "BETTYOS_API_URL" in no_api.stderr
