#!/usr/bin/env python3
"""Check the batch 2 contract (/pipeline, /ddss-sea, /internal) on synthetic rows.

    PGLITE_MODULE_PATH=/path/to/@electric-sql/pglite/dist/index.js python3 scripts/betty/test_batch2_contracts.py
    ... --regenerate   rewrites scripts/betty_apps/fixtures/batch2.json from the same run

What it checks, in PGlite (a real Postgres engine):
  1. Every batch 2 aggregate `query:` in scripts/betty/dashboard_tables.yaml runs over a synthetic betty_workforce
     schema, returns unique rows on its `key:`, and has the dimension columns the bindings read.
  2. Every binding (scripts/betty_apps/batch2_bindings.json) is run as the importer would project it: the bound
     relation, its filters, its sort and its limit. The result must equal fixtures/batch2.json, the sort must hold,
     and each App uses at most five bindings of at most 1000 rows.

The seed is invented: no source database, no live import, no live data. It is written to exercise the semantics the
README names: an all-null scope is not used (DDSS is country-only), a country with overall demands but no roles
gives zero roles, a null status or priority keeps a '(none)' group, and an unclassified skill cluster is kept.
"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
APPS = ROOT / "scripts" / "betty_apps"
FIXTURE = APPS / "fixtures" / "batch2.json"
REGENERATE = "--regenerate" in sys.argv

BATCH2_AGGREGATES = {
    "agg_ddss_demand_country",
    "agg_ddss_demand_status",
    "agg_ddss_supply_stage",
    "agg_ddss_cluster_gap",
    "agg_ddss_skill_heatmap",
    "agg_world_tomorrow_requirements",
    "agg_insight_provenance",
    "agg_source_freshness_by_family",
}
# Existing aggregate read by /internal (unchanged by this PR; checked here because the Internal App binds it).
EXISTING_AGGREGATES = {"agg_data_quality_by_source_family"}

SEED = """
create schema betty_workforce;
create table betty_workforce.demand_roles (role_id text primary key, country_code text, country_name text,
  cluster text, deal_client_group text, service_group text, role_status text, fulfillment_channel text,
  demand_type text, priority text, skill_category_group text, role_job_family_group text, quarter text,
  aging_days float8, is_overdue boolean, is_priority_account boolean);
create table betty_workforce.overall_demands (overall_demand_id text primary key, country_code text);
create table betty_workforce.mu_demands (mu_demand_id text primary key, country_code text);
create table betty_workforce.proactive_demands (proactive_demand_id text primary key, country_code text);
create table betty_workforce.supply_pipeline (supply_pipeline_id text primary key, role_id text, stage text, candidate_count int);
create table betty_workforce.role_skill (role_id text, skill_category_group text);
create table betty_workforce.insight_card_stream (country_scope text, severity_score int, headline text,
  evidence_summary text, recommended_action text, confidence_label text, validation_status text,
  rbac_scope text, why_paths text);
create table betty_workforce.world_tomorrow_requirement_sets (requirement_set_id text primary key,
  country_scope text, time_horizon text, source_type text);
create table betty_workforce.world_tomorrow_skill_requirements (skill_requirement_id text primary key,
  requirement_set_id text, skill_name text, priority_level int);
create table betty_workforce.source_files (source_file_id text primary key, source_family text, raw_row_count int,
  snapshot_date date, ingested_at timestamptz);
create table betty_workforce.insight_cards (insight_card_id text primary key, country_scope text, headline text,
  severity_score int, approved_for_executive boolean);
create table betty_workforce.insight_provenance_links (insight_provenance_link_id text primary key,
  insight_card_id text, link_order int, evidence_type text, source_table text, source_file_id text,
  raw_row_id text, source_record_id text, transformation_name text, validation_status text, why_path text);
create table betty_workforce.data_quality_checks (data_quality_check_id text primary key, severity text);
create table betty_workforce.data_quality_findings (data_quality_finding_id text primary key,
  data_quality_check_id text, source_file_id text, target_table text);

insert into betty_workforce.demand_roles values
 ('R1','SG','Singapore','Cloud','DCG1','SG1','GAP','Internal','Permanent','Critical','CloudArch','Eng','Q1',40,true,true),
 ('R2','SG','Singapore','Cloud','DCG2','SG2','Proposed','External','Contract','High','CloudArch','Eng','Q1',10,false,false),
 ('R3','SG','Singapore','Data','DCG1','SG1','Confirming','Partner','Permanent','Medium','DataEng','Data','Q2',5,false,false),
 ('R4','SG','Singapore',null,'DCG3','SG3','GAP','Internal',null,null,null,'Data','Q2',null,false,false),
 ('R5','TH','Thailand','AI','DCG4','SG4','Filled','Internal','Permanent','High','AI','Eng','Q1',3,false,false);
insert into betty_workforce.overall_demands values ('O1','SG'),('O2','SG'),('O3','ID');
insert into betty_workforce.mu_demands values ('M1','SG');
insert into betty_workforce.supply_pipeline values
 ('S1','R1','GAP',2),('S2','R1','Proposed',0),('S3','R2','Confirming',3),
 ('S4','R3','Filled',1),('S5','R5','Filled',4),('S6','R4',null,0);
insert into betty_workforce.role_skill values
 ('R1','CloudArch'),('R1','DataEng'),('R2','CloudArch'),('R3','DataEng'),('R4',null),('R5','AI');
insert into betty_workforce.insight_card_stream values
 ('SG',90,'Cloud gap','Evidence A','Build cloud bench','High','Validated','SG','why-1'),
 ('SEA',70,'Data gap','Evidence B','Hire data leads','Medium','Pending','SEA','why-2'),
 ('TH',80,'AI gap','Evidence C','Upskill AI','Low','Validated','TH','why-3'),
 ('SG',50,'Pricing gap','Evidence D','Review rates','Low','Pending','SG','why-4');
insert into betty_workforce.world_tomorrow_requirement_sets values
 ('W1','SG','Y2030','Analyst'),('W2','SEA','Y2028','Report'),('W3','TH','Y2030','Analyst');
insert into betty_workforce.world_tomorrow_skill_requirements values
 ('K1','W1','Cloud',1),('K2','W1','AI',2),('K3','W2','Data',1),('K4','W3','Robotics',1);
insert into betty_workforce.source_files values
 ('F1','hr_export',120,date '2026-10-31',timestamptz '2026-11-01 02:00:00+00'),
 ('F2','ddss_workbook',40,date '2026-11-03',timestamptz '2026-11-04 09:30:00+00'),
 ('F3','ddss_workbook',0,null,timestamptz '2026-11-05 08:00:00+00'),
 ('F4','manual_upload',0,null,timestamptz '2026-11-02 10:00:00+00');
insert into betty_workforce.insight_cards values
 ('I1','SG','Cloud gap',90,true),('I2','SEA','Data gap',70,true),('I3','TH','AI gap',80,true),
 ('I4','SG','Pricing gap',50,true),('I5','SG','Unapproved gap',95,false);
insert into betty_workforce.insight_provenance_links values
 ('P1','I1',1,'source_row','demand_roles','F2','RAW1','REC1','normalize_demand','validated','why-1'),
 ('P2','I1',2,'source_row','raw_workbook_rows','F1','RAW2',null,null,null,'why-1b'),
 ('P3','I2',1,'source_row','people','F9','RAW3',null,'normalize_people','unreviewed','why-2'),
 ('P4','I5',1,'source_row','people','F1','RAW4',null,null,null,'why-5'),
 ('P5','I4',1,'derived',null,null,null,null,'rollup_rate','unreviewed','why-4'),
 ('P6','I1',2,'source_row','demand_roles','F1','RAW6',null,null,null,'why-1c');
insert into betty_workforce.data_quality_checks values ('C1','error'),('C2','warning');
insert into betty_workforce.data_quality_findings values
 ('D1','C1','F1','people'),('D2','C2','F2','demand_roles'),('D3','C1',null,'demand_roles');
"""

tables = {
    t["name"]: t
    for t in yaml.safe_load((HERE / "dashboard_tables.yaml").read_text(encoding="utf-8"))["tables"]
}
bindings_doc = json.loads((APPS / "batch2_bindings.json").read_text(encoding="utf-8"))
bindings = bindings_doc["bindings"]
apps = bindings_doc["apps"]

# 1. Manifest shape.
assert set(apps) == {"pipeline", "ddss_sea", "internal"}, f"unexpected Apps: {sorted(apps)}"
for app, names in apps.items():
    assert len(names) <= 5, f"{app} uses more than five bindings"
    assert set(names) <= set(bindings), f"{app} names unknown bindings"
assert set().union(*apps.values()) == set(bindings), "every binding must belong to an App"
for name, b in bindings.items():
    assert b["limit"] <= 1000, f"{name}: limit above 1000"
    assert b["table"].startswith("Betty · "), f"{name}: table must be a Betty table"
    relation = b["table"].removeprefix("Betty · ")
    assert relation in tables, f"{name}: {relation} is not in dashboard_tables.yaml"
    assert set(b["fields"]) == set(b["fields"].values()), f"{name}: identity mapping expected"
    assert b["sort"]["by"] in b["fields"], f"{name}: sort column not bound"
    for flt in b.get("filters", []):
        assert flt["column"] in b["fields"], f"{name}: filter column not bound"

for name in BATCH2_AGGREGATES | EXISTING_AGGREGATES:
    assert name in tables and tables[name].get("query"), (
        f"{name}: aggregate missing from dashboard_tables.yaml"
    )
    assert tables[name].get("key") and tables[name].get("mode") != "replace", (
        f"{name}: aggregate needs key:"
    )

# Build one PGlite run: the seed, every aggregate, and every binding projected as the importer would send it.
queries = {}
for name in BATCH2_AGGREGATES | EXISTING_AGGREGATES:
    # The query text is the reviewed `query:` from dashboard_tables.yaml; nothing here is user input.
    queries["agg:" + name] = f"select * from ({tables[name]['query'].strip().rstrip(';')}) q"  # noqa: S608
for name, b in bindings.items():
    relation_name = b["table"].removeprefix("Betty · ")
    relation = (
        f"({tables[relation_name]['query'].strip().rstrip(';')}) q"
        if tables[relation_name].get("query")
        else f"betty_workforce.{relation_name} q"
    )
    cols = ", ".join(b["fields"])
    where = ""
    if b.get("filters"):
        clauses = []
        for flt in b["filters"]:
            values = ", ".join("'" + v.replace("'", "''") + "'" for v in flt["value"])
            clauses.append(f"{flt['column']} in ({values})")
        where = " where " + " and ".join(clauses)
    # Identifiers, filters, sort and limit come from the reviewed binding config, and filter values are doubled-quote escaped.
    queries["binding:" + name] = (
        f"select {cols} from {relation}{where} order by {b['sort']['by']} {b['sort']['direction']} limit {b['limit']}"  # noqa: S608
    )

PGLITE = os.environ.get("PGLITE_MODULE_PATH")
if not PGLITE:
    raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
module = Path(PGLITE).expanduser().resolve()
if not module.is_file():
    raise SystemExit(f"PGlite module not found: {module}")

runner = r"""
import { PGlite } from 'PGLITE_URL';
import fs from 'node:fs';
const payload = JSON.parse(fs.readFileSync(process.env.PAYLOAD, 'utf8'));
const db = new PGlite();
await db.exec(payload.setup);
const out = {};
for (const [name, sql] of Object.entries(payload.queries)) {
  const res = await db.query(sql);
  out[name] = res.rows;
}
process.stdout.write(JSON.stringify(out));
await db.close();
""".replace("PGLITE_URL", module.as_uri())
payload_path = (
    Path(os.environ.get("TMPDIR") or tempfile.gettempdir()) / f"batch2-payload-{os.getpid()}.json"
)
payload_path.write_text(json.dumps({"setup": SEED, "queries": queries}), encoding="utf-8")
try:
    result = subprocess.run(
        ["node", "--input-type=module", "-e", runner],
        env={**os.environ, "PAYLOAD": str(payload_path)},
        text=True,
        capture_output=True,
    )
finally:
    payload_path.unlink(missing_ok=True)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout.strip().splitlines()[-1])


def canon(rows):
    return sorted(json.dumps(r, sort_keys=True) for r in rows)


# 2. Aggregates: unique keys, and the rows the bindings read.
for name in BATCH2_AGGREGATES | EXISTING_AGGREGATES:
    rows = got["agg:" + name]
    keys = [tuple(json.dumps(r[k]) for k in tables[name]["key"]) for r in rows]
    assert len(keys) == len(set(keys)), f"{name}: duplicate rows on key {tables[name]['key']}"
    assert rows, f"{name}: no rows from the seed"

# Semantics the seed is built to test.
demand = {r["country_code"]: r for r in got["agg:agg_ddss_demand_country"]}
assert (
    demand["SG"]["demand_roles"] == 4
    and demand["SG"]["overall_demands"] == 2
    and demand["SG"]["mu_demands"] == 1
)
assert demand["ID"]["demand_roles"] == 0 and demand["ID"]["overall_demands"] == 1, (
    "a country with no roles must show zero roles, not drop"
)
assert all(r["country_code"] is not None for r in got["agg:agg_ddss_demand_country"]), (
    "DDSS has no all-scope row"
)
status = got["agg:agg_ddss_demand_status"]
assert any(r["role_status"] == "GAP" and r["priority"] == "(none)" for r in status), (
    "a null priority must keep a '(none)' group"
)
assert sum(r["role_count"] for r in status if r["country_code"] == "SG") == 4
cluster = {(r["country_code"], r["skill_cluster"]): r for r in got["agg:agg_ddss_cluster_gap"]}
assert cluster[("SG", "Unclassified")]["open_roles"] == 1, (
    "a blank skill cluster is kept as Unclassified"
)
assert cluster[("SG", "CloudArch")] == {
    "country_code": "SG",
    "skill_cluster": "CloudArch",
    "open_roles": 2,
    "with_pipeline": 2,
}, cluster[("SG", "CloudArch")]
heat = {
    (r["country_code"], r["skill_category_group"]): r for r in got["agg:agg_ddss_skill_heatmap"]
}
assert heat[("SG", "CloudArch")]["demand_index"] == 100, (
    "demand index is scaled to the country's largest category"
)
assert ("TH", "AI") in heat and ("SG", "AI") not in heat, "heatmap is per country"
stages = {(r["country_code"], r["stage"]) for r in got["agg:agg_ddss_supply_stage"]}
assert ("SG", "(none)") in stages, "a null stage keeps a '(none)' group"

# Provenance: approved cards only; a card with no link keeps one row; a link to a missing or null source file is unresolved.
prov = got["agg:agg_insight_provenance"]
assert "Unapproved gap" not in {r["headline"] for r in prov}, (
    "unapproved cards must not reach /internal"
)
assert sorted(r["card_rank"] for r in prov) == [1, 1, 1, 2, 3, 4], (
    "ranks follow severity; a card with three links shares one rank"
)
assert len({(r["card_rank"], r["link_seq"]) for r in prov}) == len(prov), (
    "link_seq keeps two links with the same link_order apart"
)
ai_gap = [r for r in prov if r["headline"] == "AI gap"]
assert len(ai_gap) == 1 and ai_gap[0]["has_link"] is False and ai_gap[0]["why_path"] is None, (
    "no link is an explicit row, not a fake one"
)
assert ai_gap[0]["source_family"] is None and ai_gap[0]["source_resolved"] is False
cloud = {r["why_path"]: r for r in prov if r["headline"] == "Cloud gap"}
assert (
    cloud["why-1"]["source_family"] == "ddss_workbook" and cloud["why-1"]["source_resolved"] is True
), "a resolvable link carries its source family"
assert (
    cloud["why-1b"]["source_family"] == "hr_export" and cloud["why-1b"]["validation_status"] is None
), "a null validation status stays null, not invented"
assert cloud["why-1c"]["link_order"] == 2 and cloud["why-1b"]["link_order"] == 2, (
    "two links can share a link_order"
)
assert all(
    r["source_resolved"] is False for r in prov if r["headline"] in {"Data gap", "Pricing gap"}
), "a link to a missing source file is unresolved"
assert all("raw_row_id" not in r and "source_record_id" not in r for r in prov), (
    "row-level ids stay out of the org-shared binding"
)

# Freshness: real timestamps only; a family with no snapshot dates shows null, not now().
fresh = {r["source_family"]: r for r in got["agg:agg_source_freshness_by_family"]}
assert fresh["ddss_workbook"] == {
    "source_family": "ddss_workbook",
    "source_file_count": 2,
    "raw_row_count": 40,
    "files_without_snapshot_date": 1,
    "latest_snapshot_date": "2026-11-03",
    "latest_ingested_at": "2026-11-05T08:00:00Z",
}, fresh["ddss_workbook"]
assert (
    fresh["manual_upload"]["latest_snapshot_date"] is None
    and fresh["manual_upload"]["latest_ingested_at"] == "2026-11-02T10:00:00Z"
)

# 3. Bindings: sort holds, limit holds, the rows equal the fixture.
computed = {}
for name, b in bindings.items():
    rows = got["binding:" + name]
    assert len(rows) <= b["limit"], f"{name}: over limit"
    sort_key = b["sort"]["by"]
    values = [r[sort_key] for r in rows]
    if b["sort"]["direction"] == "asc":
        assert values == sorted(values), f"{name}: not sorted asc by {sort_key}"
    else:
        assert values == sorted(values, reverse=True), f"{name}: not sorted desc by {sort_key}"
    assert set(rows[0]) == set(b["fields"]) if rows else True, (
        f"{name}: projection differs from fields"
    )
    computed[name] = rows
    for r in rows:
        assert len(json.dumps(r)) < 1_000_000, f"{name}: record above the 1 MB record limit"

if REGENERATE:
    FIXTURE.write_text(
        json.dumps(
            {
                "source": "synthetic seed in scripts/betty/test_batch2_contracts.py; SQL from scripts/betty/dashboard_tables.yaml "
                "(batch 2 aggregates); source semantics at t3grp/Betty a62994725d609342a580dde06ed108c5a2e61f61",
                "note": "Synthetic rows. Generated by the batch 2 test run with --regenerate. No live data was read.",
                "bindings": computed,
            },
            indent=2,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"fixture written: {FIXTURE}")

fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))["bindings"]
assert set(fixture) == set(bindings), "fixture binding set differs from the manifest"
for name in bindings:
    assert canon(fixture[name]) == canon(computed[name]), (
        f"{name}: fixture differs from the SQL output"
    )

total = sum(len(v) for v in computed.values())
print(
    f"batch2 contract checks passed: {len(bindings)} bindings, {total} rows, "
    f"aggregates {len(BATCH2_AGGREGATES) + len(EXISTING_AGGREGATES)}, Apps {sorted(apps)}"
)
