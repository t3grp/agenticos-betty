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


def test_every_query_entry_is_a_keyed_single_select_named_agg() -> None:
    aggs = [e for e in entries() if "query" in e]
    assert aggs
    for e in aggs:
        assert e["name"].startswith("agg_"), e["name"]
        assert e.get("key"), e["name"]
        assert e.get("mode") != "replace", e["name"]
        assert imp.check_query(e["name"], e["query"])
    assert len({e["name"] for e in entries()}) == len(entries())


@pytest.mark.parametrize("sql", ["select 1", "  WITH a as (select 1) select * from a;  "])
def test_check_query_accepts_a_select(sql: str) -> None:
    assert imp.check_query("x", sql) == sql.strip().rstrip(";").strip()


@pytest.mark.parametrize(
    "sql", ["delete from t", "update t set a = 1", "select 1; drop table t", ""]
)
def test_check_query_refuses_anything_else(sql: str) -> None:
    with pytest.raises(SystemExit):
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
