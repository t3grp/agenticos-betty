"""Betty dashboard importer: `query:` aggregate entries, the YAML list, and the API User-Agent."""

import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts" / "betty"
spec = importlib.util.spec_from_file_location(
    "import_dashboard_tables", SCRIPTS / "import_dashboard_tables.py"
)
imp = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = imp  # dataclasses resolves annotations through sys.modules
spec.loader.exec_module(imp)

DROPPED = {
    "people", "people_current", "person_skills", "learning_enrolments", "job_postings",
    "job_posting_skills", "skill_evidence_signals", "market_sources", "market_companies",
    "sector_classifications", "data_quality_findings", "dashboard_person_capability_rollup",
    "workforce_industry_clusters", "role_skill",
}  # fmt: skip


def entries() -> list[dict]:
    return imp.yaml.safe_load((SCRIPTS / "dashboard_tables.yaml").read_text())["tables"]


def test_raw_tables_are_not_imported() -> None:
    assert DROPPED.isdisjoint(e["name"] for e in entries())


# The PG02 rollups are query entries under their existing names, so bindings still read them.
SUPPRESSED_ROLLUPS = {"dashboard_country_count_rollup", "dashboard_service_line_mix_rollup"}


def test_every_query_entry_is_a_keyed_single_select_named_agg() -> None:
    aggs = [e for e in entries() if "query" in e]
    assert aggs
    for e in aggs:
        assert e["name"].startswith("agg_") or e["name"] in SUPPRESSED_ROLLUPS, e["name"]
        assert e.get("key"), e["name"]
        assert e.get("mode") != "replace", e["name"]
        assert imp.check_query(e["name"], e["query"])
    assert len({e["name"] for e in entries()}) == len(entries())


def test_dashboard_aggregates_keep_country_all_distinct_and_cover_dashboard_metrics() -> None:
    queries = {e["name"]: e.get("query", "") for e in entries()}
    for name in (
        "agg_learning_completion_daily",
        "agg_learning_completion_monthly",
        "agg_learning_completion_coverage",
        "agg_tenure_mix",
        "agg_workforce_sector_mix",
    ):
        assert "grouping(" in queries[name].lower()
        assert "is not null or grouping(" in queries[name].lower()
    assert "'market_trends'" in queries["agg_dashboard_counts"]
    assert "2025-09-01" in queries["agg_interventions_learning_by_level"]
    assert "2026-09-01" in queries["agg_interventions_learning_by_level"]


def test_quadrant_aggregates_capabilities_before_selecting_panel_rows() -> None:
    query = next(e["query"] for e in entries() if e["name"] == "agg_market_skill_demand")
    assert "group by country_scope, filter_scope, capability_key" in query
    assert "partition by country_scope, filter_scope" in query
    assert "where m.market_rank <= 8" in query
    assert "where display_rank <= 5" in query
    assert "where rn <= 150" not in query


def test_workforce_mix_uses_people_country_and_worker_type() -> None:
    query = next(e["query"] for e in entries() if e["name"] == "agg_workforce_sector_mix")
    assert "select p.country_code" in query
    assert "p.worker_type" in query
    assert "w.country_code" not in query
    assert "w.worker_type" not in query


def test_market_source_aggregate_matches_visible_top_six_for_each_scope() -> None:
    query = next(e["query"] for e in entries() if e["name"] == "agg_market_source_by_sector")
    assert "'all'::text as filter_scope" in query
    assert "'hps'" in query and "'mnc'" in query and "'big'" in query
    assert "partition by source_country, filter_scope" in query
    assert "where rn <= 6" in query


def test_quadrant_aggregate_matches_country_sector_and_all_scopes() -> None:
    query = next(e["query"] for e in entries() if e["name"] == "agg_market_skill_demand")
    assert "union all select 'ALL'::text" in query
    assert "('hps', 'Health & Public Service', 'HMPS')" in query
    assert "('mnc', 'MNC Clients', 'MNC')" in query
    assert "('big', 'Banking-Insurance-GLC', 'BIG')" in query
    assert "where m.market_rank <= 8" in query
    assert "where display_rank <= 5" in query
    assert "count(distinct ep.person_id)::int as people_count" in query
    assert "sum(e.people_count)::int as internal_inventory" in query
    assert "limit 5000" not in query


@pytest.mark.parametrize("sql", ["select 1", "  WITH a as (select 1) select * from a;  "])
def test_check_query_accepts_a_select(sql: str) -> None:
    assert imp.check_query("x", sql) == sql.strip().rstrip(";").strip()


@pytest.mark.parametrize(
    "sql", ["delete from t", "update t set a = 1", "select 1; drop table t", ""]
)
def test_check_query_refuses_anything_else(sql: str) -> None:
    with pytest.raises(ValueError):
        imp.check_query("x", sql)


def test_query_entry_reads_from_a_subquery_and_a_table_entry_from_its_table() -> None:
    agg = imp.SourceTable("agg_x", [("a", "text")], ["a"], query="select 1 as a")
    assert agg.source == "(select 1 as a) q"
    assert "aggregate" in agg.origin
    assert imp.SourceTable("t", [("a", "text")], ["a"]).source == '"betty_workforce"."t" q'


def test_describe_query_reads_columns_and_types_from_an_empty_run() -> None:
    class Cur:
        description = [
            SimpleNamespace(name="country_code", type_code=25),
            SimpleNamespace(name="n", type_code=23),
        ]

        def execute(self, sql, params=None):
            self.last = sql
            if "pg_type" in sql:
                self.description = None  # the second statement replaces the first one's description

        def fetchall(self):
            return [(25, "text"), (23, "integer")]

    cur = Cur()
    table = imp.describe_query(
        cur, "agg_x", "select 'SG' as country_code, 1 as n;", ["country_code"]
    )
    assert table.columns == [("country_code", "text"), ("n", "integer")]
    assert table.query == "select 'SG' as country_code, 1 as n"


def test_api_sends_a_browser_user_agent(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = {}

    def fake_urlopen(req, timeout):
        seen.update(req.header_items())

        class Res:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return json.dumps({"ok": True}).encode()

        return Res()

    monkeypatch.setattr(imp.urllib.request, "urlopen", fake_urlopen)
    assert imp.Api("https://x.test", "tok").call("GET", "/tables") == {"ok": True}
    assert seen["User-agent"].startswith("Mozilla/5.0")
    assert "python-urllib" not in seen["User-agent"].lower()
    assert seen["Authorization"] == "Bearer tok"


class FakeConn:
    def __init__(self) -> None:
        self.rollbacks = 0

    def cursor(self):
        return _Ctx()

    def set_session(self, **_: object) -> None: ...

    def rollback(self) -> None:
        self.rollbacks += 1

    def commit(self) -> None: ...

    def close(self) -> None: ...


class _Ctx:
    def __enter__(self):
        return object()

    def __exit__(self, *_: object) -> None:
        return None


def test_a_failing_query_is_reported_and_the_run_carries_on_then_exits_1(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    yaml_file = tmp_path / "t.yaml"
    yaml_file.write_text(
        "prefix: 'Betty · '\ntables:\n"
        "  - {name: agg_bad, key: [a], query: 'select 1'}\n"
        "  - {name: agg_good, key: [a], query: 'select 1'}\n"
    )
    conn = FakeConn()

    def fake_describe(cur, name, query, key):
        if name == "agg_bad":
            raise imp.psycopg2.errors.UndefinedColumn(
                "column jp.posted_date does not exist\nLINE 3: ..."
            )
        return imp.SourceTable(name, [("a", "integer")], key, query=query)

    def fake_classify(cur, table):
        table.rows, table.types = 3, {"a": "number"}

    monkeypatch.setattr(imp.psycopg2, "connect", lambda *a, **k: conn)
    monkeypatch.setattr(imp, "describe_query", fake_describe)
    monkeypatch.setattr(imp, "classify", fake_classify)
    monkeypatch.setenv("SOURCE_DATABASE_URL", "postgresql://x")
    monkeypatch.setattr(sys, "argv", ["x", "--dry-run", "--yaml", str(yaml_file)])

    assert imp.main() == 1
    out = capsys.readouterr().out
    assert "agg_bad:" in out and "FAILED: column jp.posted_date does not exist" in out
    assert "agg_good: query source=3" in out and "would import" in out
    assert conn.rollbacks == 1


class _Cursor:
    def __init__(self, rows: list[tuple]) -> None:
        self.itersize = 0
        self._rows = rows

    def execute(self, sql: str) -> None: ...

    def __iter__(self):
        return iter(self._rows)

    def close(self) -> None: ...


class _SourceConn:
    def __init__(self, rows: list[tuple]) -> None:
        self._rows = rows

    def cursor(self, name: str | None = None) -> _Cursor:
        return _Cursor(self._rows)


class _BatchApi:
    """Records each batch body and answers every record as an update."""

    def __init__(self) -> None:
        self.bodies: list[dict] = []

    def call(self, method: str, path: str, body: dict) -> dict:
        self.bodies.append(
            {"records": list(body["records"])}
        )  # load() clears its batch after the call
        return {"created": 0, "updated": len(body["records"]), "failed": []}


def test_a_rerun_sends_an_empty_cell_so_the_stored_value_is_cleared() -> None:
    table = imp.SourceTable(
        "agg_x",
        [("a", "integer"), ("n", "integer")],
        ["a"],
        query="select 1",
        rows=1,
        types={"a": "integer", "n": "integer"},
    )
    api = _BatchApi()
    res = imp.Result("agg_x", source_rows=1)
    imp.load(api, _SourceConn([(1, None)]), table, "t1", {"a": "col_a", "n": "col_n"}, res, 10_000)
    (record,) = api.bodies[0]["records"]
    assert record["values"] == {"col_a": 1, "col_n": None}
    assert (res.updated, res.failed) == (1, 0)
