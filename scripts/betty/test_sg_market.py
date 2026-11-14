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
from import_dashboard_tables import cell, external_id, record_size  # noqa: E402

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
const suppressed = [];
for (const sql of [
 "update betty_workforce.m4_ranked_signals set value_count=4 where country_code='SG'",
 "update betty_workforce.m4_talent_flow set flow_count=0 where country_code='SG'",
 "update betty_workforce.m4_competitor_watch set demand_overlap_count=1 where country_code='SG'",
 "delete from betty_workforce.m4_glassdoor_reviews where ctid in (select ctid from betty_workforce.m4_glassdoor_reviews limit 1)",
 "insert into betty_workforce.job_postings select 'extra'||n,'sg','company','active' from generate_series(1,4) n",
 "insert into betty_workforce.demand_roles values ('extra','SG','Client','GAP','Hire','Low','Tech')",
 "update betty_workforce.supply_pipeline set candidate_count=4 where role_id='r1'"
]) {
 await db.exec('begin'); await db.exec(sql);
 suppressed.push((await db.query(q)).rows); await db.exec('rollback');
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
process.stdout.write(JSON.stringify({safe,measured,suppressed,rowError,byteError,empty}));
""".replace("PGLITE_URL", module.as_uri())
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={**os.environ, "SEED": seed, "QUERY": query},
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
for case in got["suppressed"]:
    for packed in case:
        for row in packed["payload"]:
            for key, value in row.items():
                if (
                    key.endswith("_count")
                    or key.endswith("_score")
                    or key == "rating_overall"
                ):
                    assert value is None, (packed["slice_key"], key, value)
assert all(r["payload"] == [] for r in got["empty"])
assert "over 1000 packed rows" in got["rowError"], got["rowError"]
assert "over 1000000 record bytes" in got["byteError"], got["byteError"]
print(
    f"SG market passed: 13 slices, 7 suppression cases, SG isolation, empty arrays, caps; max record {max(sizes)} bytes"
)
