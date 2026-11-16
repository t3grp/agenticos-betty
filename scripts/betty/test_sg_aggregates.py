"""Run the packed SG queries with synthetic fixtures in the existing PGlite harness."""

import ast
import json
import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
entries = {
    e["name"]: e
    for e in yaml.safe_load(
        (ROOT / "scripts/betty/dashboard_tables.yaml").read_text(encoding="utf-8")
    )["tables"]
}
# Reuse the PG02 source-shaped SQL fixture without executing its standalone test.
tree = ast.parse((ROOT / "scripts/betty/test_landscape_composition.py").read_text())
fixture = next(
    ast.literal_eval(n.value)
    for n in tree.body
    if isinstance(n, ast.Assign)
    and any(isinstance(t, ast.Name) and t.id == "fixture" for t in n.targets)
)
fixture += """
alter table betty_workforce.people_current add column job_title text;
create table betty_workforce.person_skills(person_id text, skill_id text);
create table betty_workforce.skills(skill_id text);
create table betty_workforce.learning_enrolments(person_id text);
create table betty_workforce.market_sources(market_source_id text, source_country text);
create table betty_workforce.job_postings(job_posting_id text, market_source_id text, market_company_id text);
create table betty_workforce.market_companies(market_company_id text, company_sector_tag text);
create table betty_workforce.sector_classifications(job_posting_id text, priority_sector text);
create table betty_workforce.source_files(source_file_id uuid primary key, source_file_name text, source_family text);
create table betty_workforce.raw_workbook_rows(raw_row_id uuid primary key);
create table betty_workforce.dashboard_workforce_scope_rollup(country_code text, country text, source_headcount int, scoped_headcount int, excluded_headcount int, refreshed_at timestamptz);
create table betty_workforce.insight_card_stream(headline text, evidence_summary text, recommended_action text, confidence_label text, validation_status text, severity_score int, country_scope text);
"""
fixture += (ROOT / "scripts/betty_apps/fixtures/m1_source_schema.sql").read_text()
fixture += (
    ROOT / "scripts/betty_apps/fixtures/reference_datasets_schema.sql"
).read_text()
fixture += (ROOT / "scripts/betty_apps/fixtures/betty_sg_sources.sql").read_text()
fixture += """
create table betty_workforce.dashboard_demographic_mix_rollup(country_code text, mix_type text not null, label text not null, count int not null, percent int not null, sort_order int not null, refreshed_at timestamptz not null default now());
create unique index dashboard_demographic_mix_rollup_scope_uidx on betty_workforce.dashboard_demographic_mix_rollup (coalesce(country_code, '__all__'), mix_type, label);
create table betty_workforce.dashboard_industry_heatmap_column_rollup(country_code text, raw_label text not null, label text not null, headcount int not null, rank_order int not null, refreshed_at timestamptz not null default now());
create unique index dashboard_industry_heatmap_column_rollup_scope_uidx on betty_workforce.dashboard_industry_heatmap_column_rollup (coalesce(country_code, '__all__'), raw_label);
create table betty_workforce.dashboard_industry_heatmap_count_rollup(country_code text, level_label text not null, industry text not null, count int not null, refreshed_at timestamptz not null default now());
create unique index dashboard_industry_heatmap_count_rollup_scope_uidx on betty_workforce.dashboard_industry_heatmap_count_rollup (coalesce(country_code, '__all__'), level_label, industry);
create table betty_workforce.dashboard_role_family_comparison_rollup(country_code char(2), canonical_role_family_key text not null, canonical_role_family_name text, internal_supply int not null, external_demand int not null, unmapped_people_count int not null, unmapped_posting_count int not null, refreshed_at timestamptz not null default now());
create unique index dashboard_role_family_comparison_rollup_key_uidx on betty_workforce.dashboard_role_family_comparison_rollup (coalesce((country_code)::text, '__all__'), canonical_role_family_key);
insert into betty_workforce.dashboard_demographic_mix_rollup (country_code, mix_type, label, count, percent, sort_order) values
('SG', 'tenure', 'Synthetic under 2 years', 12, 40, 1),
('SG', 'tenure', 'Synthetic 2-5 years', 4, 13, 2),
('SG', 'employee_type', 'Synthetic employee', 9, 30, 1),
('MY', 'tenure', 'Synthetic MY tenure', 20, 50, 1),
(null, 'tenure', 'Synthetic all-country tenure', 20, 50, 1);
insert into betty_workforce.dashboard_industry_heatmap_column_rollup (country_code, raw_label, label, headcount, rank_order) values
('SG', 'Synthetic Industry A', 'Synthetic Industry A', 30, 1),
('SG', 'Synthetic Industry B Aligned', 'Synthetic Industry B', 3, 2),
('MY', 'Synthetic MY Industry', 'Synthetic MY Industry', 40, 1),
(null, 'Synthetic all-country industry', 'Synthetic all-country industry', 40, 1);
insert into betty_workforce.dashboard_industry_heatmap_count_rollup (country_code, level_label, industry, count) values
('SG', 'MD / Director', 'Synthetic Industry A', 6),
('SG', 'Analyst', 'Synthetic Industry A', 4),
('SG', 'Manager', 'Synthetic Industry B Aligned', 8),
('SG', 'Manager', 'Not provided', 9),
('MY', 'MD / Director', 'Synthetic MY Industry', 12),
(null, 'Manager', 'Synthetic all-country industry', 15);
insert into betty_workforce.dashboard_role_family_comparison_rollup (country_code, canonical_role_family_key, canonical_role_family_name, internal_supply, external_demand, unmapped_people_count, unmapped_posting_count) values
('SG', 'synthetic-family-a', 'Synthetic Family A', 14, 8, 6, 2),
('SG', 'synthetic-family-b', 'Synthetic Family B', 3, 11, 7, 7),
('MY', 'synthetic-family-a', 'Synthetic Family A', 20, 20, 20, 20),
(null, 'synthetic-family-c', 'Synthetic Family C', 20, 20, 20, 20);
insert into betty_workforce.m1_attrition_retention_fact
(country, reinvention_partner, management_level_group, headcount,
 voluntary_attrition_3m, involuntary_attrition_3m, kt_voluntary_attrition_3m,
 sheet_name, source_row_number)
values ('Singapore', 'threshold', 'threshold-1', 1, 0.11, 0.21, 0.31, 'test', 10),
       ('Singapore', 'threshold', 'threshold-2', 2, 0.12, 0.22, 0.32, 'test', 11),
       ('Singapore', 'threshold', 'threshold-3', 3, 0.13, 0.23, 0.33, 'test', 12),
       ('Singapore', 'threshold', 'threshold-4', 4, 0.14, 0.24, 0.34, 'test', 13),
       ('Singapore', 'threshold', 'threshold-5', 5, 1.25, 1.50, 1.75, 'test', 14);
"""
runner = r"""
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
const db=new PGlite();
let checks=0;
const check=(value)=>{assert.ok(value);checks++;};
await db.exec(process.env.FIXTURE_SQL);
const queries=JSON.parse(process.env.QUERIES);
for(const query of queries){
 const {rows}=await db.query(query);
 check(rows.length>0 && rows.length<=1000);
 check(new Set(rows.map(r=>JSON.stringify([r.view_id,r.slice_key]))).size===rows.length);
 check(rows.every(r=>Object.keys(r).sort().join(',')==='payload,slice_key,view_id'));
 check(rows.every(r=>!JSON.stringify(r).includes('Thailand') && !JSON.stringify(r).includes('"TH"')));
 check(rows.every(r=>!['person_id','candidate_id','requisition_number','source_row_id'].some(k=>k in r.payload)));
 check(rows.every(r=>Buffer.byteLength(JSON.stringify(r))<=1000000));
}
const pg03=(await db.query(queries[1])).rows;
const pg03Payloads=(viewId)=>pg03.filter(r=>r.view_id===viewId).map(r=>r.payload);
const demographic=pg03Payloads('dashboard_demographic_mix_rollup');
check(demographic.length===3 && demographic.every(p=>p.country_code==='SG'));
check(demographic.find(p=>p.label==='Synthetic 2-5 years')?.count===null);
check(demographic.find(p=>p.label==='Synthetic 2-5 years')?.percent===null);
const heatmap=pg03Payloads('agg_industry_heatmap');
check(heatmap.length===3 && heatmap.every(p=>p.country_code==='SG'));
check(heatmap.find(p=>p.level_label==='Analyst')?.count===null);
check(heatmap.find(p=>p.raw_label==='Synthetic Industry B Aligned')?.headcount===null);
check(heatmap.find(p=>p.raw_label==='Synthetic Industry B Aligned')?.count===8);
check(!heatmap.some(p=>p.raw_label==='Not provided'));
const roles=pg03Payloads('dashboard_role_family_comparison_rollup');
check(roles.length===2 && roles.every(p=>p.country_code==='SG'));
check(roles.find(p=>p.canonical_role_family_key==='synthetic-family-b')?.internal_supply===null);
check(!JSON.stringify(pg03).includes('Synthetic MY') && !JSON.stringify(pg03).includes('Synthetic all-country'));
let {rows}=await db.query(queries[0]);
const attr=rows.filter(r=>r.view_id==='agg_m1_attrition_retention').map(r=>r.payload);
check(attr.length===7 && !attr.some(r=>r.reinvention_partner==='code-only'));
check(attr.find(r=>r.management_level_group==='four').headcount===null);
check(attr.find(r=>r.management_level_group==='five').headcount===5);
for(const count of [1,2,3,4]){
 const row=attr.find(r=>r.reinvention_partner==='threshold'&&r.management_level_group===`threshold-${count}`);
 check(row&&row.headcount===null&&row.voluntary_attrition_3m===null&&row.involuntary_attrition_3m===null&&row.kt_voluntary_attrition_3m===null);
}
const attritionFive=attr.find(r=>r.reinvention_partner==='threshold'&&r.management_level_group==='threshold-5');
check(attritionFive&&attritionFive.headcount===5&&attritionFive.voluntary_attrition_3m===1.25&&attritionFive.involuntary_attrition_3m===1.5&&attritionFive.kt_voluntary_attrition_3m===1.75);
await db.exec("delete from betty_workforce.m1_attrition_retention_fact where btrim(country)='Singapore'");
({rows}=await db.query(queries[0]));
check(rows.some(r=>r.payload.reinvention_partner==='code-only'));
const hires=rows.filter(r=>r.view_id==='agg_m1_hiring').map(r=>r.payload);
check(hires.find(r=>r.status==='four').hires===null && hires.find(r=>r.status==='five').hires===5);
await db.exec("update betty_workforce.m1_oaob_hiring_fact set country='Singapore' where country='SG'");
({rows}=await db.query(queries[0]));
await db.exec("insert into betty_workforce.m1_oaob_hiring_fact(country,status,hire_type,sheet_name,source_row_number,source_file_id) values ('SG','excluded-code','test','test',99,'00000000-0000-0000-0000-000000000001')");
({rows}=await db.query(queries[0]));
check(rows.filter(r=>r.view_id==='agg_m1_hiring').length===2);
for (const [seed,message] of [
 ["insert into betty_workforce.m1_attrition_retention_fact(country,reinvention_partner,management_level_group,headcount,sheet_name,source_row_number) select 'Singapore','overflow-'||n,'test',5,'test',n from generate_series(1,1001) n", 'over 1000 groups'],
 ["insert into betty_workforce.reference_datasets(country_code,dataset_key,version,payload) values ('SG','m1.ai-first-questions',1,jsonb_build_object('statements',jsonb_build_array(jsonb_build_object('q',repeat('x',1000001)))))", 'record exceeds 1 MB']
]) {
 await db.exec('begin');
 await db.exec(seed);
 let rejected=false;
 try { await db.query(queries[0]); } catch(error) { rejected=error.message.includes(message); }
 check(rejected);
 await db.exec('rollback');
}
console.log(`${checks} checks passed`);
await db.close();
"""
env = dict(
    os.environ,
    FIXTURE_SQL=fixture,
    QUERIES=json.dumps(
        [entries[n]["query"] for n in ("agg_sg_executive", "agg_sg_landscape")]
    ),
)
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env=env,
    check=False,
    text=True,
    capture_output=True,
)
print(result.stdout, end="")
print(result.stderr, end="")
raise SystemExit(result.returncode)
