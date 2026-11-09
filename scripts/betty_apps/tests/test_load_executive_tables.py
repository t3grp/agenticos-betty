"""Tests for load_executive_tables.py.

The source is a throwaway Postgres 16 started from the local binaries (initdb/pg_ctl) with a made-up
betty_workforce schema; the API is an in-process HTTP fake that records every call. The importer runs
unchanged. No production host or secret is touched.

Run: python3 -m pytest scripts/betty_apps/tests -q   (needs psycopg2, pyyaml, pytest and Postgres binaries)
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psycopg2
import pytest
import yaml

HERE = Path(__file__).resolve().parent
APPS = HERE.parent
WRAPPER = APPS / "load_executive_tables.py"
YAML = APPS / "executive_tables.yaml"
BINDINGS = APPS / "executive_bindings.json"

spec = importlib.util.spec_from_file_location("load_executive_tables", WRAPPER)
wrapper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wrapper)

SCOPE_LABELS = [
    "country_code",
    "country",
    "default_scope_mode",
    "scope_basis",
    "source_headcount",
    "scoped_headcount",
    "excluded_headcount",
    "refreshed_at",
]
INSIGHT_LABELS = [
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
]
SCOPE_TABLE = "Betty · dashboard_workforce_scope_rollup"
INSIGHT_TABLE = "Betty · insight_card_stream"

SCHEMA_SQL = """
create schema betty_workforce;
create table betty_workforce.dashboard_workforce_scope_rollup (
  country_code text primary key, country text, default_scope_mode text, scope_basis text,
  source_headcount int, scoped_headcount int, excluded_headcount int, refreshed_at timestamptz,
  internal_note text);
insert into betty_workforce.dashboard_workforce_scope_rollup values
  ('SG', 'Singapore', 'scoped', 'fixture SG basis', 300, 250, 50, '2026-11-08T00:00:00Z', 'not for the page'),
  ('MY', 'Malaysia', 'scoped', 'fixture MY basis', 200, 150, 50, '2026-11-08T00:00:00Z', 'not for the page');
create table betty_workforce.insight_card_stream (
  insight_card_id text primary key, headline text, evidence_summary text, recommended_action text,
  confidence_label text, validation_status text, rbac_scope text, why_paths text,
  country_scope text, severity_score int, owner_email text);
insert into betty_workforce.insight_card_stream values
  ('c1', 'Fixture SG card', 'e1', 'a1', 'high', 'validated', 'org', 'p1', 'SG', 80, 'fixture@example.invalid'),
  ('c2', 'Fixture SEA card', 'e2', 'a2', 'medium', 'validated', 'org', 'p2', 'SEA', 90, 'fixture@example.invalid'),
  ('c3', 'Fixture MY card', 'e3', 'a3', 'high', 'validated', 'org', 'p3', 'MY', 99, 'fixture@example.invalid'),
  ('c4', 'Fixture SG tie', 'e4', 'a4', 'low', 'draft', 'org', 'p4', 'SG', 80, 'fixture@example.invalid');
"""


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture(scope="session")
def pg_base_url():
    initdb, pg_ctl = shutil.which("initdb"), shutil.which("pg_ctl")
    if initdb is None or pg_ctl is None:
        pytest.skip("Postgres binaries (initdb, pg_ctl) not on PATH")
    root = tempfile.mkdtemp(prefix="betty-apps-pg-", dir="/tmp")
    data, sock_dir, port = os.path.join(root, "data"), root, free_port()
    subprocess.run([initdb, "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8"], check=True, capture_output=True)
    subprocess.run(
        [
            pg_ctl,
            "-D",
            data,
            "-o",
            f"-p {port} -k {sock_dir} -c listen_addresses=127.0.0.1 -c fsync=off",
            "-l",
            os.path.join(root, "pg.log"),
            "-w",
            "start",
        ],
        check=True,
        capture_output=True,
    )
    yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    subprocess.run([pg_ctl, "-D", data, "-m", "fast", "stop"], capture_output=True, check=False)
    shutil.rmtree(root, ignore_errors=True)


@pytest.fixture()
def source_url(pg_base_url):
    """A freshly seeded betty_workforce schema for each test."""
    conn = psycopg2.connect(pg_base_url)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute("drop schema if exists betty_workforce cascade")
        cur.execute(SCHEMA_SQL)
    conn.close()
    return pg_base_url


class FakeTablesApi:
    """The subset of the AgenticOS Tables API the importer calls, held in memory."""

    def __init__(self) -> None:
        self.tables: dict[str, dict] = {}  # name -> {id, columns: {label: column_id}, records: {ext: values}}
        self.calls: list[tuple[str, str, dict | None]] = []
        self.creates = 0
        self.creates_records = 0
        self.updates = 0
        self.lock = threading.Lock()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self._handler())
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def _handler(self):
        api = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args) -> None:  # keep test output quiet
                pass

            def _send(self, status: int, body: dict) -> None:
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def _body(self) -> dict | None:
                size = int(self.headers.get("Content-Length") or 0)
                return json.loads(self.rfile.read(size)) if size else None

            def _route(self, method: str) -> None:
                assert self.headers.get("Authorization") == "Bearer test-token"
                body = self._body()
                path = urllib.parse.urlsplit(self.path)
                with api.lock:
                    api.calls.append((method, path.path, body))
                    self._dispatch(method, path, body)

            def _dispatch(self, method, path, body) -> None:
                parts = path.path.removeprefix("/api/v1").strip("/").split("/")
                if method == "GET" and parts == ["tables"]:
                    query = urllib.parse.parse_qs(path.query).get("q", [""])[0]
                    items = [{"id": t["id"], "name": n} for n, t in api.tables.items() if query in n]
                    return self._send(200, {"items": items, "has_more": False})
                if method == "POST" and parts == ["tables"]:
                    assert body["visibility"] == "org", "tables must be org-only"
                    table_id = f"t{len(api.tables) + 1}"
                    columns = {c["label"]: f"{table_id}-{c['label']}" for c in body["columns"]}
                    api.tables[body["name"]] = {"id": table_id, "columns": columns, "records": {}}
                    api.creates += 1
                    return self._send(201, self._table_body(table_id))
                if method == "GET" and len(parts) == 2 and parts[0] == "tables":
                    return self._send(200, self._table_body(parts[1]))
                if method == "POST" and len(parts) == 4 and parts[0] == "tables" and parts[3] == "batch":
                    return self._send(200, api._batch(parts[1], body))
                return self._send(404, {"error": {"code": "NOT_FOUND", "message": path.path}})

            def _table_body(self, table_id: str) -> dict:
                table = next(t for t in api.tables.values() if t["id"] == table_id)
                return {"id": table_id, "columns": [{"id": cid, "label": lab} for lab, cid in table["columns"].items()]}

            do_GET = lambda self: self._route("GET")
            do_POST = lambda self: self._route("POST")

        return Handler

    def _batch(self, table_id: str, body: dict) -> dict:
        table = next(t for t in self.tables.values() if t["id"] == table_id)
        valid_ids = set(table["columns"].values())
        created = updated = 0
        for record in body["records"]:
            assert set(record) == {"external_id", "values"}, "record contract: external_id + values only"
            assert set(record["values"]) <= valid_ids, "values keyed by column id"
            current = table["records"].get(record["external_id"])
            if current is None:
                created += 1
                self.creates_records += 1
            elif current != record["values"]:
                updated += 1
            table["records"][record["external_id"]] = record["values"]
        self.updates += updated
        return {"created": created, "updated": updated, "failed": []}

    def records(self, label: str) -> dict:
        return self.tables[label]["records"]

    def labels(self, label: str) -> set[str]:
        return set(self.tables[label]["columns"])


@pytest.fixture()
def api():
    fake = FakeTablesApi()
    yield fake
    fake.close()


def run_wrapper(args: list[str], source: str, api_url: str | None = None) -> subprocess.CompletedProcess:
    env = {**os.environ, "SOURCE_DATABASE_URL": source, "BETTYOS_TOKEN": "test-token"}
    env["BETTYOS_API_URL"] = api_url or "http://127.0.0.1:1"  # unreachable on purpose for dry runs
    return subprocess.run([sys.executable, str(WRAPPER), *args], capture_output=True, text=True, env=env, check=False)


def seed_insight_rows(source: str, count: int) -> None:
    conn = psycopg2.connect(source)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(
            "insert into betty_workforce.insight_card_stream "
            "select 'bulk-' || g, 'Bulk', 'e', 'a', 'low', 'draft', 'org', 'p', 'SG', 1, 'x@example.invalid' "
            "from generate_series(1, %s) g",
            (count,),
        )
    conn.close()


# ---- no database needed ----


def test_restricted_config_has_exactly_the_two_executive_reads():
    config = yaml.safe_load(YAML.read_text())
    assert config["prefix"] == "Betty · "
    names = [entry["name"] for entry in config["tables"]]
    assert names == ["dashboard_workforce_scope_rollup", "insight_card_stream"]
    for entry in config["tables"]:
        assert "query" in entry and "mode" not in entry, "keyed aggregates only, no replace mode"
        assert entry["key"], "every entry is keyed, so a run never prunes"
    assert "where country_scope in ('SG', 'SEA')" in config["tables"][1]["query"]


def test_frontend_labels_are_exactly_the_imported_columns():
    queries = {entry["name"]: entry["query"] for entry in yaml.safe_load(YAML.read_text())["tables"]}
    assert columns_of(queries["dashboard_workforce_scope_rollup"]) == SCOPE_LABELS
    assert columns_of(queries["insight_card_stream"]) == INSIGHT_LABELS


def columns_of(query: str) -> list[str]:
    """Output labels of a flat select list: the last word of each comma-separated item."""
    select_list = query.split(" from ")[0].removeprefix("select").replace("\n", " ")
    return [item.split()[-1] for item in select_list.split(",")]


def test_bindings_manifest_stays_inside_the_artifact_limits():
    manifest = json.loads(BINDINGS.read_text())["bindings"]
    assert 1 <= len(manifest) <= 5
    for name, binding in manifest.items():
        assert binding["limit"] <= 1000
        assert len(binding["fields"]) <= 50
        assert name.replace("_", "").isalnum() and name == name.lower()
    insight = manifest["insight_cards"]
    assert insight["table"] == INSIGHT_TABLE
    assert insight["fields"] == INSIGHT_LABELS[1:]
    assert insight["filters"] == [{"column": "country_scope", "op": "in", "value": ["SG", "SEA"]}]
    assert insight["sort"] == {"by": "severity_score", "direction": "desc"}
    assert manifest["scope_rollup"]["fields"] == SCOPE_LABELS


def test_problems_flags_skips_failures_and_oversize_sources():
    clean = (
        "dashboard_workforce_scope_rollup: source=2 est_json=0.0MB written=2\n"
        "insight_card_stream: query source=3 est_json=0.0MB written=3\n"
        "\nTables: 2 started, 0 skipped. est_json_total=0.0MB of 1024.0MB\n"
    )
    assert wrapper.problems(clean, 0, dry_run=False) == []
    skipped = clean.replace("source=3 est_json=0.0MB written=3", "source=3 est_json=0.0MB SKIPPED (rows > 1000)")
    skipped = skipped.replace("0 skipped", "1 skipped")
    assert any("SKIPPED" in p for p in wrapper.problems(skipped, 0, dry_run=False))
    assert any("skipped" in p for p in wrapper.problems(skipped, 0, dry_run=False))
    over = clean.replace("source=3", "source=1001")
    assert any("ceiling" in p for p in wrapper.problems(over, 0, dry_run=False))
    assert any("exited 1" in p for p in wrapper.problems(clean, 1, dry_run=False))
    assert any("missing" in p for p in wrapper.problems("\nTables: 0 started, 0 skipped.\n", 0, dry_run=False))


def test_dry_run_exit_1_is_accepted_only_for_the_importers_planned_rows_accounting():
    """The importer exits 1 on any dry run with rows (unaccounted = source). Only that exit is accepted."""
    planned = (
        "dashboard_workforce_scope_rollup: query source=2 columns=8 key=['country_code'] would import\n"
        "insight_card_stream: query source=3 columns=10 key=['insight_card_id'] would import\n"
        "\nTables: 2 started, 0 skipped. est_json_total=0.0MB of 1024.0MB\n"
        "Rows: source=5 = written 0 (created=0 updated=0) + unchanged 0 + failed 0 + too_large 0 + skipped 0 + "
        "not written (quota) 0 + not written (error) 0; unaccounted=5; pruned=0\n"
    )
    assert wrapper.problems(planned, 1, dry_run=True) == []
    assert any("exited 1" in p for p in wrapper.problems(planned, 1, dry_run=False)), "a write must not accept it"
    failed_rows = planned.replace("failed 0", "failed 2").replace("unaccounted=5", "unaccounted=3")
    assert any("exited 1" in p for p in wrapper.problems(failed_rows, 1, dry_run=True))
    assert any(
        "FAILED" in p
        for p in wrapper.problems(
            planned.replace(
                "insight_card_stream: query source=3 columns=10 key=['insight_card_id'] would import",
                "insight_card_stream: FAILED: x",
            ),
            1,
            True,
        )
    )


def test_refuses_to_run_without_a_mode():
    result = subprocess.run([sys.executable, str(WRAPPER)], capture_output=True, text=True, check=False)
    assert result.returncode == 2
    assert "--dry-run" in result.stderr and "--write" in result.stderr


# ---- source database, fake API ----


def test_dry_run_reads_only_the_needed_rows_and_sends_nothing(source_url, api):
    result = run_wrapper(["--dry-run"], source_url, api.url)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "dashboard_workforce_scope_rollup: query source=2" in result.stdout  # SG and MY
    assert "insight_card_stream: query source=3" in result.stdout  # c1, c2, c4; MY c3 excluded
    assert "EXECUTIVE LOAD OK (dry run)" in result.stdout
    assert api.calls == [], "dry run must make no API call"


def test_dry_run_refuses_a_source_over_the_ceiling(source_url, api):
    seed_insight_rows(source_url, 1001)  # 1004 SG+SEA rows, over 1000
    result = run_wrapper(["--dry-run"], source_url, api.url)
    assert result.returncode == 1
    assert "insight_card_stream" in result.stdout and "SKIPPED" in result.stdout
    assert "EXECUTIVE LOAD FAILED" in result.stderr
    assert api.calls == []


def test_write_sends_the_contract_and_reruns_upsert_without_duplicates(source_url, api):
    first = run_wrapper(["--write"], source_url, api.url)
    assert first.returncode == 0, first.stdout + first.stderr
    assert api.labels(SCOPE_TABLE) == set(SCOPE_LABELS)
    assert api.labels(INSIGHT_TABLE) == set(INSIGHT_LABELS)
    assert "owner_email" not in str(api.labels(INSIGHT_TABLE))
    assert sorted(api.records(SCOPE_TABLE)) == ["MY", "SG"]
    assert sorted(api.records(INSIGHT_TABLE)) == ["c1", "c2", "c4"]  # MY c3 never sent
    assert api.creates == 2, "one table per Executive read"
    created_before = api.creates_records
    assert created_before == 5, "2 scope rows + 3 insight rows"

    second = run_wrapper(["--write"], source_url, api.url)
    assert second.returncode == 0
    assert api.creates_records == created_before, "a rerun creates no record"
    assert api.updates == 0, "a rerun with no source change updates nothing"

    conn = psycopg2.connect(source_url)
    conn.autocommit = True
    conn.cursor().execute(
        "update betty_workforce.insight_card_stream set headline = 'changed' where insight_card_id = 'c1'"
    )
    conn.close()
    third = run_wrapper(["--write"], source_url, api.url)
    assert third.returncode == 0
    assert api.updates == 1, "the one changed headline is updated in place"
    assert api.creates_records == created_before, "still no duplicate record"
    assert len(api.records(INSIGHT_TABLE)) == 3


def test_write_refuses_an_oversize_table_and_creates_nothing_for_it(source_url, api):
    seed_insight_rows(source_url, 1001)
    result = run_wrapper(["--write"], source_url, api.url)
    assert result.returncode == 1
    assert "insight_card_stream" in result.stdout and "SKIPPED" in result.stdout
    assert INSIGHT_TABLE not in api.tables, "a skipped table is never created or written"
    assert not any(path.endswith("/records/batch") and "t2" in path for _, path, _ in api.calls)
