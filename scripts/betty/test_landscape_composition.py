#!/usr/bin/env python3
"""Execute the importer query against source-shaped tables in local PGlite."""

import json
import os
import subprocess
import sys
import types
from pathlib import Path

import yaml

try:
    import psycopg2  # noqa: F401
except ModuleNotFoundError:
    sys.modules["psycopg2"] = types.SimpleNamespace(Error=Exception)
from import_dashboard_tables import cell, column_type, external_id, record_size

entries = {
    item["name"]: item
    for item in yaml.safe_load(Path(__file__).with_name("dashboard_tables.yaml").read_text())[
        "tables"
    ]
}
entry = entries["agg_landscape_composition"]
query = entry["query"]
country_query = entries["dashboard_country_count_rollup"]["query"]
service_query = entries["dashboard_service_line_mix_rollup"]["query"]
assert entry["key"] == ["country_code", "sector"]
PGLITE_MODULE = os.environ.get("PGLITE_MODULE_PATH")
if not PGLITE_MODULE:
    raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
module = Path(PGLITE_MODULE).expanduser()
if not module.is_file():
    raise SystemExit(f"PGlite module not found: {module}")
module = module.resolve()

fixture = r"""
create schema betty_workforce;
create table betty_workforce.people_current (
  person_id text, country_code text, market text, source_row_payload jsonb,
  role_family text, worker_type text
);
create table betty_workforce.workforce_industry_clusters (person_id text, leadership_cluster text);
create table betty_workforce.dashboard_country_count_rollup (
  country_code text, country text, headcount int, share int, status text, sort_order int,
  refreshed_at timestamptz default null
);
create table betty_workforce.dashboard_service_line_mix_rollup (
  country_code text, service_line text, headcount int, share int, rank_order int,
  refreshed_at timestamptz default null
);
create table betty_workforce.dashboard_worker_type_rollup (
  country_code text, worker_type text, headcount int, rent_signal_count int
);
create table betty_workforce.dashboard_industry_cluster_rollup (
  country_code text, leadership_cluster text, raw_industry_level_1 text, raw_industry text,
  headcount int, requires_human_review boolean, source_trace text, rank_order int
);

insert into betty_workforce.people_current values
 ('sg1','SG','Singapore','{"Cost Center Level 2":"Zulu","Job Family Group":"Ops"}','Manager','employee'),
 ('sg2','SG','Singapore','{"Cost Center Level 2":"Alpha","Job Family Group":" "}','SG','employee'),
 ('sg3','SG','Singapore','{"Cost Center Level 2":"Beta","Job Family Group":"Finance"}','Analyst','employee'),
 ('sg4','SG','Singapore','{"Cost Center Level 2":"Gamma","Job Family Group":"Ops"}','Manager','employee'),
 ('sg5','SG','Singapore','{"Cost Center Level 2":"Delta","Job Family Group":"Ops"}','Consultant','employee'),
 ('sg6','SG','Singapore','{"Cost Center Level 2":"Epsilon","Job Family Group":"Finance"}','Senior Manager','employee'),
 ('sg7','SG','Singapore','{"Cost Center Level 2":"Zeta","Job Family Group":"Ops"}','Unclassified','employee'),
 ('sg8','SG','Singapore','{"Cost Center Level 2":"Contingent","Job Family Group":"Ignored"}','Analyst','contingent'),
 ('my1','MY',null,'{"Cost Center Level 2":"MY Service","Job Family Group":"MY Ops"}','Director','employee');
insert into betty_workforce.workforce_industry_clusters values
 ('sg1','HMPS'),('sg1','HMPS'),('sg2','HMPS'),('sg3','HMPS'),('sg4','HMPS'),('sg5','HMPS'),('sg6','HMPS'),('sg7','HMPS'),
 ('sg3','MNC'),('sg8','HMPS'),('sg8','MNC'),('my1','BIG');

insert into betty_workforce.dashboard_country_count_rollup values
 ('SG','Stored Singapore',701,92,'stored',1), ('MY','Stored Malaysia',41,8,'stored',2);
insert into betty_workforce.dashboard_service_line_mix_rollup values
 ('SG','Rollup A',90,90,1),('SG','Rollup B',4,4,2),('SG','Rollup C',3,3,3),('SG','Rollup D',2,2,4),('SG','Rollup E',1,1,5),('SG','Rollup omitted',0,0,6),
 ('MY','Rollup MY',41,100,1);
insert into betty_workforce.dashboard_worker_type_rollup values
 ('SG','employee',701,0),('SG','contingent',12,12),('MY','employee',41,0);
insert into betty_workforce.dashboard_industry_cluster_rollup
select 'SG', case when n <= 11 then 'HMPS' else 'MNC' end, 'raw-l1-'||n, 'raw-'||n,
       100-n, n % 2 = 0, jsonb_build_object('source_row', n)::text, n
  from generate_series(1, 12) n;
insert into betty_workforce.dashboard_industry_cluster_rollup values
 ('MY','BIG','MY L1','MY raw',41,false,'{"source":"my"}',1);
"""

runner = r"""
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
const db = new PGlite();
await db.exec(process.env.FIXTURE_SQL);
const { rows } = await db.query(process.env.LANDSCAPE_SQL);
await db.exec(`insert into betty_workforce.dashboard_country_count_rollup values
  ('FX4','Fixture four',4,40,'fixture',3),('FX5','Fixture five',5,50,'fixture',4)`);
const { rows: countryRows } = await db.query(process.env.COUNTRY_SQL);
const { rows: serviceRows } = await db.query(process.env.SERVICE_SQL);
const assert = (condition, message) => { if (!condition) throw new Error(message); };
assert(countryRows.find((row) => row.country_code === 'FX4').headcount === null && countryRows.find((row) => row.country_code === 'FX4').share === null, 'country count and share under five must be null');
assert(countryRows.find((row) => row.country_code === 'FX5').headcount === 5 && countryRows.find((row) => row.country_code === 'FX5').share === 50, 'country count and share at five must stay visible');
assert(serviceRows.find((row) => row.service_line === 'Rollup B').headcount === null && serviceRows.find((row) => row.service_line === 'Rollup B').share === null, 'service-line count and share under five must be null');
assert(serviceRows.find((row) => row.service_line === 'Rollup A').headcount === 90 && serviceRows.find((row) => row.service_line === 'Rollup A').share === 90, 'service-line count and share at five or more must stay visible');
const byKey = new Map(rows.map((row) => [`${row.country_code}:${row.sector}`, row]));
assert(rows.length === 8, `expected 8 country/scope rows, got ${rows.length}`);
assert([...byKey.keys()].every((key) => !key.startsWith('ALL:') && !key.includes('SEA')), 'synthetic country key emitted');
const suppressed = (row, ...keys) => keys.every((key) => row[key] === null);
const sgAll = byKey.get('SG:all');
assert(sgAll.country_rows[0].headcount === 701 && sgAll.country_rows[0].country === 'Stored Singapore', 'all country path must reuse its source rollup');
assert(sgAll.service_rows.length === 5 && sgAll.service_rows[0].service_line === 'Rollup A', 'all service path must preserve the stored top-five rollup');
assert(sgAll.service_rows[0].headcount === 90 && sgAll.service_rows[0].share === 90, 'a count of 5 or more must stay visible');
assert(suppressed(sgAll.service_rows[1], 'headcount', 'share'), 'a count under 5 must be suppressed, share included');
assert(sgAll.worker_type_rows.find((row) => row.worker_type === 'employee').headcount === 701, 'all worker path must reuse its source rollup');
assert(sgAll.industry_cluster_rows.length === 10 && typeof sgAll.industry_cluster_rows[0].source_trace === 'string' && JSON.parse(sgAll.industry_cluster_rows[0].source_trace).source_row === 1 && sgAll.industry_cluster_rows.some((row) => row.requires_human_review), 'industry rollup top ten must preserve text trace and review fields');
const sgHps = byKey.get('SG:hps');
assert(sgHps.country_rows[0].headcount === 7 && sgHps.country_rows[0].share === 100, 'HPS employee denominator or duplicate EXISTS join is wrong');
assert(sgHps.worker_type_rows.find((row) => row.worker_type === 'employee').headcount === 7, 'employee count changed after duplicate cluster membership');
assert(suppressed(sgHps.worker_type_rows.find((row) => row.worker_type === 'contingent'), 'headcount', 'rent_signal_count'), 'contingent counts under 5 must be suppressed');
assert(sgHps.service_rows.length === 5 && sgHps.service_rows.map((row) => row.service_line).join(',') === 'Alpha,Beta,Delta,Epsilon,Gamma', 'sector service top-five order or ties changed');
assert(sgHps.service_rows.every((row) => suppressed(row, 'headcount', 'share')), 'service-line counts under 5 must be suppressed, shares included');
assert(sgHps.industry_cluster_rows.length === 10 && sgHps.industry_cluster_rows.every((row) => row.leadership_cluster === 'HMPS'), 'sector cluster filter or top-ten cap is wrong');
assert(sgHps.role_family_rows.every((row) => !['sg','singapore','th','thailand','my','malaysia','id','indonesia'].includes(row.role_family.toLowerCase())), 'country labels leaked into role families');
assert(suppressed(sgHps.role_family_rows.find((row) => row.role_family === 'Manager'), 'headcount', 'share'), 'role-family counts under 5 must be suppressed, shares included');
assert(suppressed(sgHps.job_family_group_rows.find((row) => row.label === 'Unclassified'), 'headcount'), 'job-family blank fallback count under 5 must be suppressed');
assert(sgHps.job_family_group_rows.every((row) => suppressed(row, 'headcount', 'share')), 'job-family counts under 5 must be suppressed, shares included');
assert(suppressed(byKey.get('SG:mnc').country_rows[0], 'headcount'), 'MNC scope reused HPS population');
assert(suppressed(byKey.get('MY:big').country_rows[0], 'headcount') && byKey.get('MY:big').country_rows[0].country === 'MY', 'MY compatibility country or country-code fallback was omitted');
assert(byKey.get('MY:hps').country_rows.length === 0 && byKey.get('MY:hps').service_rows.length === 0, 'empty sector must stay empty');
assert(rows.every((row) => Buffer.byteLength(JSON.stringify(row)) < 1000000), 'row exceeds importer record-byte limit');
assert(rows.length <= 1000, 'query exceeds importer row limit');
console.log(`landscape composition SQL fixtures passed: ${rows.length} rows; max record ${Math.max(...rows.map((row) => Buffer.byteLength(JSON.stringify(row))))} bytes`);
console.log(JSON.stringify(rows));
await db.close();
"""

result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={
        **os.environ,
        "COUNTRY_SQL": country_query,
        "FIXTURE_SQL": fixture,
        "LANDSCAPE_SQL": query,
        "PGLITE_MODULE_PATH": str(module),
        "SERVICE_SQL": service_query,
    },
    text=True,
    capture_output=True,
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
lines = result.stdout.splitlines()
rows = json.loads(lines[-1])
converted = []
for row in rows:
    values = {
        name: cell(value, column_type("jsonb" if isinstance(value, (dict, list)) else "text", None))
        for name, value in row.items()
    }
    for name in (
        "country_rows",
        "service_rows",
        "worker_type_rows",
        "industry_cluster_rows",
        "role_family_rows",
        "job_family_group_rows",
    ):
        assert json.loads(values[name]) == row[name], f"importer JSON conversion changed {name}"
    converted.append(values)

identities = [external_id(row, entry["key"], {}) for row in rows]
assert len(identities) == len(set(identities)) == 8, "importer stable keys are not unique"
sizes = [record_size(row) for row in converted]
assert len(rows) <= 1000 and max(sizes) < 1_000_000, "importer row or record limit exceeded"
print(
    f"{lines[0]}\ncountry and service-line rollup suppression passed: 4 is null; 5 and 90 stay visible"
)
print(f"importer conversion and stable keys passed; max converted record {max(sizes)} bytes")
