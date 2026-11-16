#!/usr/bin/env python3
"""Synthetic PGlite acceptance for SG market binding; no source database reads.

Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js and run this file.
Schema columns verified at Betty 29eafce3166b1e47427e8e69f36583a1b0648c0f.
"""

import json
import os
import subprocess
import sys
import types
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
try:
    import psycopg2  # noqa: F401
except ModuleNotFoundError:
    sys.modules["psycopg2"] = types.SimpleNamespace(Error=Exception)
from import_dashboard_tables import cell, external_id, record_size

entries = yaml.safe_load((HERE / "dashboard_tables.yaml").read_text(encoding="utf-8"))[
    "tables"
]
matches = [e for e in entries if e["name"] == "agg_sg_market"]
assert len(matches) == 1
entry = matches[0]
query = entry["query"]
assert entry["key"] == ["view_id", "slice_key"]
assert "limit " not in query.lower()
assert "betty_workforce.people" not in query
module = Path(os.environ["PGLITE_MODULE_PATH"]).resolve()
assert module.is_file(), module
seed = """
create schema betty_workforce;
create table betty_workforce.market_sources (market_source_id text, source_country text, source_name text, source_type text);
create table betty_workforce.market_companies (market_company_id text, company_name text, company_sector_tag text);
create table betty_workforce.job_postings (job_posting_id text, market_source_id text, market_company_id text, job_status text);
create table betty_workforce.job_posting_skills (job_posting_id text, skill_name_normalized text);
create table betty_workforce.demand_roles (role_id text, country_code text, master_client_name text, role_status text,
 fulfillment_channel text, priority text, cluster text);
create table betty_workforce.supply_pipeline (role_id text, stage text, channel text, candidate_count int);
create table betty_workforce.m4_ranked_signals (country_code text, signal_type text, sector_tag text, label text, value_count int);
create table betty_workforce.m4_talent_flow (country_code text, company_name text, sector_tag text, flow_direction text, flow_count int);
create table betty_workforce.m4_competitor_watch (country_code text, competitor_name text, sector_tag text, demand_overlap_count int);
create table betty_workforce.m4_sentiment_signals (country_code text, sentiment_topic text, metric_label text,
 denominator_label text, reason_category text, metric_value numeric);
create table betty_workforce.m4_tension_scores (country_code text, sector_tag text, skill_category text,
 action_horizon text, tension_score int, recruiting_urgency_score int, poaching_intensity_score int);
create table betty_workforce.m4_glassdoor_reviews (country_code text, company_name text, rating_business_outlook text,
 rating_recommend_to_friend text, rating_overall numeric, summary text);
insert into betty_workforce.market_sources values ('sg','SG','Jobs','public'),('my','MY','FOREIGN','private');
insert into betty_workforce.market_companies values ('company','Company','Technology');
insert into betty_workforce.job_postings select 'sg'||n,'sg','company','active' from generate_series(1,5) n;
insert into betty_workforce.job_postings values ('foreign','my','company','active'),('inactive','sg','company','closed');
insert into betty_workforce.job_posting_skills select 'sg'||n,'Cloud' from generate_series(1,5) n;
insert into betty_workforce.demand_roles select 'r'||n,'SG','Client','GAP','Hire','High','Tech' from generate_series(1,5) n;
insert into betty_workforce.demand_roles values ('foreign','MY','FOREIGN','FOREIGN','FOREIGN','FOREIGN','FOREIGN');
insert into betty_workforce.supply_pipeline values ('r1','Screen','Agency',5),('foreign','FOREIGN','FOREIGN',1);
insert into betty_workforce.m4_ranked_signals values ('SG','Hiring','Tech','Cloud',5),('MY','FOREIGN','FOREIGN','FOREIGN',1);
insert into betty_workforce.m4_talent_flow values ('SG','Company','Tech','in',5),('MY','FOREIGN','FOREIGN','FOREIGN',1);
insert into betty_workforce.m4_competitor_watch values ('SG','Company','Tech',5),('MY','FOREIGN','FOREIGN',1);
insert into betty_workforce.m4_sentiment_signals select 'SG','Culture','Positive','Reviews','Culture',80 from generate_series(1,5);
insert into betty_workforce.m4_tension_scores select 'SG','Tech','Cloud','Now',0,20,30 from generate_series(1,5);
insert into betty_workforce.m4_glassdoor_reviews select 'SG','Company','Positive','Yes',4,'PRIVATE REVIEW' from generate_series(1,5);
"""
runner = r"""
import {PGlite} from 'PGLITE_URL';
const db = new PGlite();
await db.exec(process.env.SEED);
const q = process.env.QUERY;
const safe = (await db.query(q)).rows;
const measured = (await db.query(q.replace("select view_id, slice_key, 'SG'::text as country_code, payload",
 'select view_id, slice_key, record_bytes'))).rows;
const cases = {};
const mutations = {
 ranked_small: "update betty_workforce.m4_ranked_signals set value_count=4 where country_code='SG'",
 flow_zero: "update betty_workforce.m4_talent_flow set flow_count=0 where country_code='SG'",
 competitor_small: "update betty_workforce.m4_competitor_watch set demand_overlap_count=1 where country_code='SG'",
 review_small: "delete from betty_workforce.m4_glassdoor_reviews where ctid in (select ctid from betty_workforce.m4_glassdoor_reviews limit 1)",
 skill_complement: "insert into betty_workforce.job_postings select 'extra'||n,'sg','company','active' from generate_series(1,4) n",
 status_small: "insert into betty_workforce.demand_roles values ('extra','SG','Client','GAP','Hire','Low','Tech')",
 supply_small: "update betty_workforce.supply_pipeline set candidate_count=4 where role_id='r1'",
 supply_null: "update betty_workforce.supply_pipeline set candidate_count=null where role_id='r1'",
 tension_small: "delete from betty_workforce.m4_tension_scores where ctid in (select ctid from betty_workforce.m4_tension_scores limit 1)",
 sentiment_small: "delete from betty_workforce.m4_sentiment_signals where ctid in (select ctid from betty_workforce.m4_sentiment_signals limit 1)",
 summed_rows: `update betty_workforce.supply_pipeline set candidate_count=2 where role_id='r1';
 insert into betty_workforce.supply_pipeline values ('r1','Screen','Agency',3);
 update betty_workforce.m4_ranked_signals set value_count=2 where country_code='SG';
 insert into betty_workforce.m4_ranked_signals values ('SG','Hiring','Tech','Cloud',3);
 update betty_workforce.m4_talent_flow set flow_count=2 where country_code='SG';
 insert into betty_workforce.m4_talent_flow values ('SG','Company','Tech','in',3);
 update betty_workforce.m4_competitor_watch set demand_overlap_count=2 where country_code='SG';
 insert into betty_workforce.m4_competitor_watch values ('SG','Company','Tech',3)`,
 mostly_large: `insert into betty_workforce.market_companies values
 ('b','Large B','Technology'),('c','Large C','Technology'),('small','Small Company','Technology');
 insert into betty_workforce.job_postings select 'b'||n,'sg','b','active' from generate_series(1,10) n;
 insert into betty_workforce.job_postings select 'c'||n,'sg','c','active' from generate_series(1,20) n;
 insert into betty_workforce.job_postings values ('small','sg','small','active');
 insert into betty_workforce.demand_roles select 'b'||n,'SG','Large B','GAP','Hire','High','Tech' from generate_series(1,10) n;
 insert into betty_workforce.demand_roles select 'c'||n,'SG','Large C','GAP','Hire','High','Tech' from generate_series(1,20) n;
 insert into betty_workforce.demand_roles values ('small','SG','Small Client','GAP','Hire','High','Tech')`,
 large_company_set: `insert into betty_workforce.market_companies
 select 'bulk-'||company_number,
        'Synthetic Company '||lpad(company_number::text, 4, '0'), 'Synthetic Sector'
   from generate_series(1,2000) as companies(company_number);
 insert into betty_workforce.job_postings
 select 'bulk-'||company_number||'-'||posting_number, 'sg', 'bulk-'||company_number, 'active'
   from generate_series(1,2000) as companies(company_number)
   cross join lateral generate_series(1, 5 + (company_number % 6)) as postings(posting_number)`,
 pooled_other: `insert into betty_workforce.market_companies values
 ('small2','Small Two','Technology'),('small4','Small Four','Technology');
 insert into betty_workforce.job_postings select 'two'||n,'sg','small2','active' from generate_series(1,2) n;
 insert into betty_workforce.job_postings select 'four'||n,'sg','small4','active' from generate_series(1,4) n;
 insert into betty_workforce.demand_roles select 'two'||n,'SG','Small Two','GAP','Hire','High','Tech' from generate_series(1,2) n;
 insert into betty_workforce.demand_roles select 'four'||n,'SG','Small Four','GAP','Hire','High','Tech' from generate_series(1,4) n`,
 source_small: `insert into betty_workforce.market_sources values
 ('small','SG','Small Source','public'),('big','SG','Large Source','public');
 insert into betty_workforce.job_postings values ('small','small','company','active');
 insert into betty_workforce.job_postings select 'big'||n,'big','company','active' from generate_series(1,10) n`,
 single_small: `insert into betty_workforce.market_companies values ('small','Small Company','Technology');
 insert into betty_workforce.job_postings values ('small','sg','small','active');
 insert into betty_workforce.demand_roles values ('small','SG','Small Client','GAP','Hire','High','Tech')`,
 two_fives: `insert into betty_workforce.market_companies values ('small','Small Company','Technology'),('five','Five Company','Technology');
 insert into betty_workforce.job_postings values ('small','sg','small','active');
 insert into betty_workforce.job_postings select 'five'||n,'sg','five','active' from generate_series(1,5) n;
 insert into betty_workforce.demand_roles values ('small','SG','Small Client','GAP','Hire','High','Tech');
 insert into betty_workforce.demand_roles select 'five'||n,'SG','Five Client','GAP','Hire','High','Tech' from generate_series(1,5) n`,
 source_single_small: `insert into betty_workforce.market_sources values ('small','SG','Small Source','public');
 insert into betty_workforce.job_postings values ('small','small','company','active')`,
 source_two_fives: `insert into betty_workforce.market_sources values ('small','SG','Small Source','public'),('five','SG','Five Source','public');
 insert into betty_workforce.job_postings values ('small','small','company','active');
 insert into betty_workforce.job_postings select 'five'||n,'five','company','active' from generate_series(1,5) n`,
 source_pooled: `insert into betty_workforce.market_sources values
 ('two','SG','Small Two','public'),('four','SG','Small Four','public');
 insert into betty_workforce.job_postings select 'two'||n,'two','company','active' from generate_series(1,2) n;
 insert into betty_workforce.job_postings select 'four'||n,'four','company','active' from generate_series(1,4) n`,
 mixed_cells: `insert into betty_workforce.m4_ranked_signals values ('SG','Hiring','Tech','Small',4);
 insert into betty_workforce.m4_tension_scores select 'SG','Small','Cloud','Now',90,90,90 from generate_series(1,4);
 insert into betty_workforce.m4_glassdoor_reviews select 'SG','Small','Positive','Yes',1,'PRIVATE REVIEW' from generate_series(1,4)`,
 source_unpaired: `insert into betty_workforce.market_sources values ('small','SG','Small Source','private');
 insert into betty_workforce.job_postings values ('small','small','company','active')`,
 sector_small: `insert into betty_workforce.market_companies values
 ('small','Small Company','Small Sector'),('big','Big Company','Large Sector');
 insert into betty_workforce.job_postings values ('small','sg','small','active');
 insert into betty_workforce.job_postings select 'big'||n,'sg','big','active' from generate_series(1,10) n`
};
for (const [name, sql] of Object.entries(mutations)) {
 await db.exec('begin'); await db.exec(sql);
 cases[name] = (await db.query(q)).rows; await db.exec('rollback');
}
let rowError='', byteError='';
try {await db.query(q.replace('from redacted p','from redacted p cross join generate_series(1,78)'));}
catch(e) {rowError=e.message;}
await db.exec(`update betty_workforce.market_companies set company_name=repeat('"\\界',100000)`);
try {await db.query(q);} catch(e) {byteError=e.message;}
for (const t of ['market_sources','market_companies','job_postings','job_posting_skills','demand_roles','supply_pipeline',
 'm4_ranked_signals','m4_talent_flow','m4_competitor_watch','m4_sentiment_signals','m4_tension_scores','m4_glassdoor_reviews'])
 await db.exec('truncate betty_workforce.'+t);
const empty = (await db.query(q)).rows;
await db.close();
process.stdout.write(JSON.stringify({safe,measured,cases,rowError,byteError,empty}));
""".replace("PGLITE_URL", module.as_uri())
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={**os.environ, "SEED": seed, "QUERY": query},
    check=False,
    capture_output=True,
    text=True,
    encoding="utf-8",
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout)
assert len(got["safe"]) == 13
expected = {
    "pipeline": {"demand_status", "supply_stage"},
    "clients": {"client_demand", "company_postings"},
    "market": {"sector_pulse", "source_postings", "skill_demand"},
    "signals": {
        "ranked_signals",
        "talent_flow",
        "competitor_watch",
        "sentiment_signals",
        "tension_scores",
        "review_sentiment",
    },
}
assert {(r["view_id"], r["slice_key"]) for r in got["safe"]} == {
    (v, s) for v, slices in expected.items() for s in slices
}
seen: dict[str, int] = {}
ids = []
sizes = []
for row in got["safe"]:
    assert set(row) == {"view_id", "slice_key", "country_code", "payload"}
    assert row["country_code"] == "SG"
    assert len(row["payload"]) == 1
    assert "PRIVATE" not in json.dumps(row) and "FOREIGN" not in json.dumps(row)
    ids.append(external_id(row, entry["key"], seen))
    values = {
        f"00000000-0000-0000-0000-{i:012d}": cell(v, "long_text")
        for i, v in enumerate(row.values(), 1)
    }
    sizes.append(record_size(values))
    assert json.loads(values["00000000-0000-0000-0000-000000000004"]) == row["payload"]
    measured = next(
        r["record_bytes"] for r in got["measured"] if r["slice_key"] == row["slice_key"]
    )
    assert sizes[-1] <= measured <= 1_000_000
assert len(set(ids)) == 13
safe = {r["slice_key"]: r["payload"][0] for r in got["safe"]}
assert safe["sector_pulse"]["posting_count"] == 5
assert safe["skill_demand"]["posting_count"] == 5
assert safe["supply_stage"]["candidate_count"] == 5
assert safe["review_sentiment"]["review_count"] == 5
assert safe["review_sentiment"]["rating_overall"] == 4
assert safe["tension_scores"]["tension_score"] == 0


def slices(rows: list[dict]) -> dict[str, list[dict]]:
    return {row["slice_key"]: row["payload"] for row in rows}


def assert_hidden(rows: list[dict]) -> None:
    for row in rows:
        for key, value in row.items():
            if key.endswith(("_count", "_score")) or key == "rating_overall":
                assert value is None, (key, value)


baseline = slices(got["safe"])
cases = {name: slices(rows) for name, rows in got["cases"].items()}
for name, affected in {
    "ranked_small": "ranked_signals",
    "flow_zero": "talent_flow",
    "competitor_small": "competitor_watch",
    "review_small": "review_sentiment",
    "supply_small": "supply_stage",
    "supply_null": "supply_stage",
    "tension_small": "tension_scores",
    "sentiment_small": "sentiment_signals",
}.items():
    assert_hidden(cases[name][affected])
    assert {key: value for key, value in cases[name].items() if key != affected} == {
        key: value for key, value in baseline.items() if key != affected
    }, name
assert_hidden(cases["skill_complement"]["skill_demand"])
assert cases["skill_complement"]["sector_pulse"][0]["posting_count"] == 9
assert cases["skill_complement"]["company_postings"][0]["posting_count"] == 9
assert_hidden(cases["status_small"]["demand_status"])
assert cases["status_small"]["client_demand"][0]["role_count"] == 6
assert cases["summed_rows"] == baseline
large = cases["mostly_large"]
assert large["sector_pulse"][0]["posting_count"] == 36
assert large["demand_status"][0]["role_count"] == 36
for key, label, count in [
    ("company_postings", "company_name", "posting_count"),
    ("client_demand", "master_client_name", "role_count"),
]:
    cells = {row[label]: row[count] for row in large[key]}
    assert cells == {
        "Other (<5 each)": None,
        "Company" if key == "company_postings" else "Client": None,
        "Large B": None,
        "Large C": 20,
    }, cells
    pooled = {row[label]: row[count] for row in cases["pooled_other"][key]}
    assert pooled["Other (<5 each)"] == 6
    assert sum(pooled.values()) == 11
assert cases["pooled_other"]["sector_pulse"][0]["posting_count"] == 11
assert cases["pooled_other"]["demand_status"][0]["role_count"] == 11
source = {
    row["source_name"]: row["posting_count"]
    for row in cases["source_small"]["source_postings"]
}
assert source == {"Other (<5 each)": None, "Jobs": None, "Large Source": None}, source
assert cases["source_small"]["sector_pulse"][0]["posting_count"] == 16
for name in ("single_small", "two_fives"):
    for key in (
        "company_postings",
        "sector_pulse",
        "source_postings",
        "skill_demand",
        "demand_status",
    ):
        assert_hidden(cases[name][key])
    assert cases[name]["review_sentiment"] == baseline["review_sentiment"]
assert_hidden(cases["single_small"]["client_demand"])
assert sorted(
    row["role_count"]
    for row in cases["two_fives"]["client_demand"]
    if row["role_count"] is not None
) == [5]
for name in ("source_single_small", "source_two_fives"):
    for key in ("company_postings", "sector_pulse", "source_postings", "skill_demand"):
        assert_hidden(cases[name][key])
    assert cases[name]["demand_status"] == baseline["demand_status"]
pooled_sources = {
    row["source_name"]: row["posting_count"]
    for row in cases["source_pooled"]["source_postings"]
}
assert pooled_sources == {"Jobs": 5, "Other (<5 each)": 6}, pooled_sources
assert (
    sum(pooled_sources.values())
    == cases["source_pooled"]["sector_pulse"][0]["posting_count"]
)
for key, count in [
    ("ranked_signals", "value_count"),
    ("tension_scores", "signal_count"),
    ("review_sentiment", "review_count"),
]:
    assert sorted(
        row[count] for row in cases["mixed_cells"][key] if row[count] is not None
    ) == [5]
    hidden = [row for row in cases["mixed_cells"][key] if row[count] is None]
    assert len(hidden) == 1
    assert_hidden(hidden)
assert_hidden(cases["source_unpaired"]["source_postings"])
assert cases["source_unpaired"]["sector_pulse"][0]["posting_count"] == 6
sectors = {
    row["sector"]: row["posting_count"] for row in cases["sector_small"]["sector_pulse"]
}
assert sectors == {"Small Sector": None, "Technology": None, "Large Sector": 10}, (
    sectors
)
companies = {
    row["sector"]: row["posting_count"]
    for row in cases["sector_small"]["company_postings"]
}
assert companies == sectors
large_company_counts = [
    (f"Synthetic Company {company_number:04d}", 5 + company_number % 6)
    for company_number in range(1, 2001)
]
large_company_counts.sort(key=lambda company: (-company[1], company[0]))
large_company_rows = cases["large_company_set"]["company_postings"]
large_company_names = {
    row["company_name"] for row in large_company_rows if row["company_name"] != "Other"
}
assert large_company_names == {name for name, _ in large_company_counts[:200]}
overflow_rows = [row for row in large_company_rows if row["company_name"] == "Other"]
assert len(overflow_rows) == 1, overflow_rows
assert overflow_rows[0]["posting_count"] == 5 + sum(
    count for _, count in large_company_counts[200:]
)
assert len(large_company_rows) == 201, large_company_rows
assert all(
    len(json.dumps(row["payload"], ensure_ascii=False)) < 100_000
    for row in got["cases"]["large_company_set"]
)
assert all(r["payload"] == [] for r in got["empty"])
assert "over 1000 packed rows" in got["rowError"], got["rowError"]
assert "over 1000000 record bytes" in got["byteError"], got["byteError"]
print(
    f"SG market passed: 13 slices, {len(cases)} grouped suppression cases, "
    f"SG isolation, empty arrays, caps; max record {max(sizes)} bytes"
)
