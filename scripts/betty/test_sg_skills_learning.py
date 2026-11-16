#!/usr/bin/env python3
"""Run binding 3's SG-only PG04/PG05 query on synthetic PGlite rows.

Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js, then run this file.
No source database or live import is used. Source columns were checked against
t3grp/Betty 29eafce3166b1e47427e8e69f36583a1b0648c0f, at
betty-next/lib/betty/orm/schema/{dashboard-rollups,workforce}.ts,
betty-next/lib/betty/repositories/dashboard-rollups.ts and migration
091_person_capability_supply_rollup.sql. This complements test_skills_composition.py.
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
from import_dashboard_tables import cell, column_type, external_id, record_size

entries = yaml.safe_load((HERE / "dashboard_tables.yaml").read_text(encoding="utf-8"))["tables"]
matches = [entry for entry in entries if entry["name"] == "agg_sg_skills_learning"]
assert len(matches) == 1
entry = matches[0]
query = entry["query"]
assert entry["key"] == ["view_id", "slice_key"]
assert "limit " not in query.lower(), "do not silently truncate payloads"
assert "count(*) > 1000" in query and "max(record_bytes) > 1000000" in query

EXPECTED = {
    "readiness": {
        "dashboard_skills_readiness_rollup",
        "agg_career_level_readiness",
        "agg_skill_breadth",
        "agg_capability_adjacency",
        "agg_skills_at_risk",
    },
    "learning": {
        "dashboard_learning_capability_rollup",
        "agg_learning_completion_monthly",
        "agg_learning_completion_coverage",
        "agg_interventions_learning_by_level",
        "agg_evidence_source_mix",
    },
}
READINESS_COUNTS = {
    "people_count",
    "mapped_supply",
    "specialist_supply",
    "market_demand",
    "learning_support",
    "low_signal_count",
    "validated_supply",
    "available_supply",
}
READINESS_DERIVED = {
    "ready_depth",
    "demand_gap",
    "readiness_score",
    "confidence_score",
    "evidence_confidence_score",
    "evidence_freshness_days",
    "readiness_gap",
    "threshold_status",
    "build_capacity_score",
    "buy_market_supply_score",
    "borrow_partner_score",
    "rent_vendor_score",
    "intervention_feasibility",
    "trend_direction",
    "previous_readiness_score",
}
seed = """
create schema betty_workforce;
create table betty_workforce.dashboard_skills_readiness_rollup (
 country_code text, skill_name text, specialisation_status text, proficiency_level text, readiness_scope text,
 people_count int, sort_order int, refreshed_at timestamptz, capability_key text, classification_status text,
 classification_confidence text, classification_rule_version text, classification_rationale text, source_signal text,
 readiness_score int, ready_depth numeric, mapped_supply int, specialist_supply int, market_demand int,
 demand_gap numeric, learning_support int, recommended_action text, confidence_score int, low_signal_count int,
 evidence_confidence_score int, evidence_freshness_days int, validated_supply int, available_supply numeric,
 target_readiness_score int, readiness_gap int, threshold_status text, build_capacity_score int,
 buy_market_supply_score int, borrow_partner_score int, rent_vendor_score int, intervention_feasibility text,
 trend_direction text, previous_readiness_score int
);
create table betty_workforce.dashboard_learning_capability_rollup (
 country_code text, capability_category text, capability_confidence text, capability_rationale text,
 capability_review_status text, enrolment_count int, rank_order int, refreshed_at timestamptz, capability_key text,
 classification_status text, classification_rule_version text, source_signal text
);
create table betty_workforce.dashboard_person_capability_rollup (
 country_code text, person_id text, capability_key text, capability_name text, management_level text,
 proficiency_weight numeric(6,2), roster_exited boolean, terminated_12m boolean, snapshot_date date,
 primary key (country_code, person_id, capability_key)
);
create table betty_workforce.people_current (
 person_id text, country_code text, worker_type text, management_level text
);
create table betty_workforce.people (person_id text, country_code text, worker_type text);
create table betty_workforce.learning_enrolments (
 person_id text, course_id text, transaction_date date, completion_date date, completion_status text,
 learning_hours numeric
);
create table betty_workforce.skill_evidence_signals (person_id text, evidence_type text);
insert into betty_workforce.dashboard_skills_readiness_rollup
select 'SG','Skill '||n, 'Specialist','Expert','core', n,n,'2026-11-01', 'cap-'||n,
 'classified','high','v1','PRIVATE RATIONALE','PRIVATE SIGNAL',0,100,10,10,10,0,10,'PRIVATE ACTION',80,10,
 80,1,10,10,70,70,'Below target',90,80,70,60,'High','Flat',null from generate_series(0,5) n;
insert into betty_workforce.dashboard_skills_readiness_rollup
select 'SG','Shared capability','Specialist','Expert','core', 10,10,'2026-11-01', 'shared',
 'classified','high','v1','PRIVATE RATIONALE','PRIVATE SIGNAL',90,100,10,10,10,0,10,'PRIVATE ACTION',80,10,
 80,1,10,10,70,-20,'Ready',90,80,70,60,'High','Flat',80;
insert into betty_workforce.dashboard_skills_readiness_rollup
select 'SG','Shared capability','Specialist','Beginner','core', 4,11,'2026-11-01', 'shared',
 'classified','high','v1','PRIVATE RATIONALE','PRIVATE SIGNAL',90,100,10,10,10,0,10,'PRIVATE ACTION',80,10,
 80,1,10,10,70,-20,'Ready',90,80,70,60,'High','Flat',80;
insert into betty_workforce.dashboard_skills_readiness_rollup
select 'TH','FOREIGN',null,null,null,100,1,null,'foreign',null,null,null,null,null,
 90,100,100,100,100,0,100,null,90,100,90,1,100,100,70,-20,null,90,90,90,90,null,null,90;
insert into betty_workforce.dashboard_skills_readiness_rollup
select null,'ALL SCOPE',null,null,null,100,1,null,'all',null,null,null,null,null,
 90,100,100,100,100,0,100,null,90,100,90,1,100,100,70,-20,null,90,90,90,90,null,null,90;
insert into betty_workforce.dashboard_learning_capability_rollup values
 ('SG','Cloud','high','PRIVATE RATIONALE','reviewed',10,1,null,'cloud','classified','v1','PRIVATE SIGNAL'),
 ('SG','Data','low','PRIVATE RATIONALE','review',4,2,null,'data','classified','v1','PRIVATE SIGNAL'),
 ('TH','FOREIGN','high','PRIVATE RATIONALE','reviewed',100,1,null,'foreign','classified','v1','PRIVATE SIGNAL'),
 (null,'ALL SCOPE','high','PRIVATE RATIONALE','reviewed',100,1,null,'all','classified','v1','PRIVATE SIGNAL');
insert into betty_workforce.people_current
select 'private-person-'||n, 'SG', 'employee', 'Manager' from generate_series(1,6) n;
insert into betty_workforce.people_current values ('foreign-person','TH','employee','FOREIGN'),
 ('contractor','SG','contractor','Analyst');
insert into betty_workforce.people select person_id,country_code,worker_type from betty_workforce.people_current;
insert into betty_workforce.dashboard_person_capability_rollup
select 'SG','private-person-'||n,'cloud','Cloud','Manager',1.5,true,true,'2026-11-01'
 from generate_series(1,6) n;
insert into betty_workforce.dashboard_person_capability_rollup
select 'SG','private-person-'||n,'data','Data','Manager',1.5,false,true,'2026-11-01'
 from generate_series(1,4) n;
insert into betty_workforce.dashboard_person_capability_rollup values
 ('TH','foreign-person','foreign','FOREIGN','FOREIGN',9,true,true,'2026-11-01');
insert into betty_workforce.learning_enrolments
select 'private-person-'||n,'course','2025-09-01','2026-01-01','Completed',2 from generate_series(1,6) n;
insert into betty_workforce.learning_enrolments
select 'private-person-'||n,'course','2026-08-31','2026-02-01','Completed',2 from generate_series(1,4) n;
insert into betty_workforce.learning_enrolments values
 ('private-person-1','course','2026-09-01','2026-01-01','Incomplete',999),
 ('private-person-1','course','2025-08-31','2026-01-01','Not Completed',999),
 ('private-person-1','course',null,null,'Completed',999),
 ('contractor','course',null,'2026-01-01','Completed',999),
 ('foreign-person','course','2025-09-01','2026-01-01','Completed',999);
insert into betty_workforce.skill_evidence_signals
select 'private-person-'||n,'assessed' from generate_series(1,5) n;
insert into betty_workforce.skill_evidence_signals values ('private-person-6','self-reported'),
 ('foreign-person','FOREIGN'),('contractor','contractor-evidence');
"""

module_env = os.environ.get("PGLITE_MODULE_PATH")
if not module_env:
    raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
module = Path(module_env).resolve()
if not module.is_file():
    raise SystemExit(f"PGlite module not found: {module}")

runner = r"""
import { PGlite } from 'PGLITE_URL';
const db = new PGlite();
await db.exec(process.env.SETUP_SQL);
const query = process.env.PROJECTION_SQL;
const initial = (await db.query(query)).rows;
const measured = (await db.query(query.replace(
  "select view_id, slice_key, 'SG'::text as country_code, payload",
  'select view_id, slice_key, record_bytes'
))).rows;
await db.exec(`begin;
 delete from betty_workforce.dashboard_skills_readiness_rollup where capability_key <> 'cap-5'
   or country_code is distinct from 'SG';
 truncate betty_workforce.dashboard_person_capability_rollup;
 insert into betty_workforce.dashboard_person_capability_rollup
 select 'SG','private-person-'||n,k,k,'Manager',1,true,true,'2026-11-01'
 from generate_series(1,5) n cross join (values ('cloud'),('data')) caps(k);`);
const safeSupply = (await db.query(query)).rows;
// Every sensitive input count must independently mask its derived values.
const countChecks = [];
for (const key of JSON.parse(process.env.COUNT_FIELDS)) {
  await db.exec('savepoint count_check');
  await db.exec(`update betty_workforce.dashboard_skills_readiness_rollup set ${key} = 4
    where capability_key = 'cap-5';`);
  countChecks.push((await db.query(query)).rows.find(
    r => r.slice_key === 'dashboard_skills_readiness_rollup'
  ).payload.find(r => r.capability_key === 'cap-5'));
  await db.exec('rollback to savepoint count_check');
}
await db.exec('rollback');
// Career total 9 minus A+B overlap 5 must not reveal the small A-only bucket 4.
await db.exec(`begin;
 truncate betty_workforce.dashboard_skills_readiness_rollup,
 betty_workforce.dashboard_person_capability_rollup;
 insert into betty_workforce.dashboard_person_capability_rollup
 select 'SG','private-person-'||n,'a','A','Manager',1,true,true,'2026-11-01'
 from generate_series(1,9) n;
 insert into betty_workforce.dashboard_person_capability_rollup
 select 'SG','private-person-'||n,'b','B','Manager',1,true,true,'2026-11-01'
 from generate_series(1,5) n;`);
const subtraction = (await db.query(query)).rows;
await db.exec('rollback');
await db.exec(`begin;
 insert into betty_workforce.dashboard_person_capability_rollup
 select 'SG','private-person-'||n,'test-'||k,'Test '||k,'Manager',1,false,false,'2026-11-01'
 from generate_series(1, 5) n cross join generate_series(1, 9) k;
 insert into betty_workforce.dashboard_person_capability_rollup values
 ('SG','private-person-1','one','One','Manager',1,false,false,'2026-11-01'),
 ('SG','private-person-1','two','Two','Manager',1,false,false,'2026-11-01'),
 ('SG','private-person-2','two','Two','Manager',1,false,false,'2026-11-01');`);
const adjacencyEdges = (await db.query(query)).rows.find(r => r.slice_key === 'agg_capability_adjacency').payload;
await db.exec('rollback');
// The ten fixed slices cannot exceed the row cap today. Exercise the actual
// fail-loud expression against a future expansion, without adding a LIMIT.
let rowError = '';
try { await db.query(query.replace('from redacted p', 'from redacted p cross join generate_series(1, 101)')); }
catch (e) { rowError = e.message; }
await db.exec(`delete from betty_workforce.learning_enrolments where completion_date = '2026-02-01';
 delete from betty_workforce.dashboard_learning_capability_rollup where capability_category = 'Data';`);
const safe = (await db.query(query)).rows;
await db.exec(`update betty_workforce.dashboard_skills_readiness_rollup
 set skill_name = repeat('"\\界', 100000) where country_code = 'SG' and capability_key = 'cap-5';`);
let byteError = '';
try { await db.query(query); } catch (e) { byteError = e.message; }
await db.exec(`truncate betty_workforce.dashboard_skills_readiness_rollup,
 betty_workforce.dashboard_learning_capability_rollup, betty_workforce.dashboard_person_capability_rollup,
 betty_workforce.learning_enrolments, betty_workforce.skill_evidence_signals;`);
const empty = (await db.query(query)).rows;
process.stdout.write(JSON.stringify({initial, measured, countChecks, adjacencyEdges, safeSupply, subtraction,
 safe, empty, rowError, byteError}));
await db.close();
""".replace("PGLITE_URL", module.as_uri())
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={
        **os.environ,
        "SETUP_SQL": seed,
        "PROJECTION_SQL": query,
        "COUNT_FIELDS": json.dumps(sorted(READINESS_COUNTS)),
    },
    capture_output=True,
    text=True,
    encoding="utf-8",
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout)
initial = got["initial"]
assert len(initial) == 10 <= 1000
assert {(row["view_id"], row["slice_key"]) for row in initial} == {
    (view, key) for view, keys in EXPECTED.items() for key in keys
}
seen: dict[str, int] = {}
identifiers = []
sizes = []
for row in initial:
    assert set(row) == {"view_id", "slice_key", "country_code", "payload"}
    assert row["country_code"] == "SG"
    identifiers.append(external_id(row, entry["key"], seen))
    values = {
        f"00000000-0000-0000-0000-{i:012d}": cell(
            value, column_type("jsonb" if key == "payload" else "text", None)
        )
        for i, (key, value) in enumerate(row.items(), 1)
    }
    sizes.append(record_size(values))
    measured = next(
        value["record_bytes"] for value in got["measured"] if value["slice_key"] == row["slice_key"]
    )
    assert measured >= sizes[-1], (
        "SQL byte guard must include importer escaping and UUID column keys"
    )
    encoded = json.dumps(row)
    for forbidden in (
        "PRIVATE",
        "FOREIGN",
        "ALL SCOPE",
        "private-person-",
        "person_id",
        "source_signal",
        "classification_rationale",
        "capability_rationale",
        "recommended_action",
    ):
        assert forbidden not in encoded, forbidden
assert len(set(identifiers)) == len(initial)
assert max(sizes) <= 1_000_000
data = {row["slice_key"]: row["payload"] for row in initial}
for row in data["dashboard_skills_readiness_rollup"]:
    assert all(row[key] is None for key in READINESS_COUNTS | READINESS_DERIVED), row
assert data["agg_career_level_readiness"] == [
    {"band": "Manager", "people": None, "ready_depth": None, "depth_per_person": None}
]
assert all(row["people"] is None for row in data["agg_skill_breadth"])
assert data["agg_capability_adjacency"] == [{"source": "Cloud", "target": "Data", "people": None}]
assert len(got["adjacencyEdges"]) > 30, "no inherited top-30 truncation"
assert all(row["people"] is None for row in got["adjacencyEdges"])
assert all(
    row["people"] is None
    for row in got["adjacencyEdges"]
    if row["source"] in {"One", "Two"} or row["target"] in {"One", "Two"}
)
assert any({row["source"], row["target"]} == {"Cloud", "One"} for row in got["adjacencyEdges"])
assert any({row["source"], row["target"]} == {"Cloud", "Two"} for row in got["adjacencyEdges"])
assert all(
    row[key] is None for row in got["countChecks"] for key in READINESS_COUNTS | READINESS_DERIVED
)
risks = {row["capability_key"]: row for row in data["agg_skills_at_risk"]}
assert risks["cloud"]["at_risk_people"] is None and risks["cloud"]["at_risk_depth"] is None
assert all(
    risks["data"][key] is None
    for key in ("at_risk_people", "roster_exited", "terminated_12m", "at_risk_depth")
)
assert all(row["enrolment_count"] is None for row in data["dashboard_learning_capability_rollup"])
assert len(data["agg_learning_completion_monthly"]) == 2
assert all(
    row[key] is None
    for row in data["agg_learning_completion_monthly"]
    for key in ("completions", "distinct_learners", "total_hours")
)
assert all(value is None for value in data["agg_learning_completion_coverage"][0].values())
assert data["agg_interventions_learning_by_level"] == [
    {"management_level": "Manager", "learners": 6, "hours": 20}
]
assert data["agg_evidence_source_mix"] == [
    {"evidence_type": "assessed", "people": 5},
    {"evidence_type": "self-reported", "people": None},
]
safe = {row["slice_key"]: row["payload"] for row in got["safe"]}
assert safe["agg_learning_completion_monthly"] == [
    {
        "completion_month": "2026-01",
        "completions": 6,
        "distinct_learners": 6,
        "total_hours": 12,
    }
]
assert safe["agg_learning_completion_coverage"] == [
    {
        "min_date": "2026-01-01",
        "max_date": "2026-01-01",
        "total_completions": 6,
        "total_distinct_learners": 6,
    }
]
assert safe["dashboard_learning_capability_rollup"][0]["enrolment_count"] == 10
safe_supply = {row["slice_key"]: row["payload"] for row in got["safeSupply"]}
assert safe_supply["agg_capability_adjacency"] == [
    {"source": "cloud", "target": "data", "people": 5}
]
assert safe_supply["agg_career_level_readiness"] == [
    {"band": "Manager", "people": 5, "ready_depth": 10, "depth_per_person": 2}
]
safe_readiness = safe_supply["dashboard_skills_readiness_rollup"][0]
assert safe_readiness["people_count"] == 5 and safe_readiness["readiness_score"] == 0
assert safe_readiness["demand_gap"] == 0 and safe_readiness["previous_readiness_score"] is None
for slice_row in got["subtraction"]:
    if slice_row["view_id"] == "readiness":
        for row in slice_row["payload"]:
            for key in {
                "people",
                "at_risk_people",
                "roster_exited",
                "terminated_12m",
                "ready_depth",
                "at_risk_depth",
                "depth_per_person",
            } & row.keys():
                assert row[key] is None, (slice_row["slice_key"], key, row[key])
assert all(row["payload"] == [] for row in got["empty"]), (
    "empty source must remain empty, never fabricated zero"
)
assert "over 1000 packed rows" in got["rowError"], got["rowError"]
assert "over 1000000 record bytes" in got["byteError"], got["byteError"]
RULE_C_RESET = """
truncate betty_workforce.people_current, betty_workforce.people, betty_workforce.learning_enrolments,
 betty_workforce.dashboard_person_capability_rollup, betty_workforce.dashboard_skills_readiness_rollup,
 betty_workforce.dashboard_learning_capability_rollup, betty_workforce.skill_evidence_signals;
"""


# Seed SQL for the synthetic rule C rows: prefixes, counts and worker types are literals written in this test.
def rule_c_people(prefix: str, count: int, worker_type: str = "employee") -> str:
    return (
        "insert into betty_workforce.people_current select "  # noqa: S608
        f"'{prefix}-'||n, 'SG', '{worker_type}', 'Consultant' from generate_series(1, {count}) n;"
    )


def rule_c_capabilities(prefix: str, count: int) -> str:
    return (
        "insert into betty_workforce.dashboard_person_capability_rollup select "  # noqa: S608
        f"'SG', '{prefix}-'||n, 'cloud', 'Cloud', 'Consultant', 1, true, true, '2026-11-01' "
        f"from generate_series(1, {count}) n;"
    )


def rule_c_learners(prefix: str, count: int) -> str:
    return (
        "insert into betty_workforce.learning_enrolments select "  # noqa: S608
        f"'{prefix}-'||n, 'course', '2026-01-01', '2026-01-01', 'Completed', 2 "
        f"from generate_series(1, {count}) n;"
    )


# Learners and hours hide when people and learners are 1 to 4 apart on either pair: employees per
# management_level (the agg_sg_planning people_raw population), or career people per band (career_counts).
# Each case is rolled back, so every case starts from the same base seed.
RULE_C_CASES = {
    "hidden_9_6": rule_c_people("emp", 9)
    + rule_c_capabilities("emp", 9)
    + rule_c_learners("emp", 6),
    "shown_10_5": rule_c_people("emp", 10)
    + rule_c_capabilities("emp", 10)
    + rule_c_learners("emp", 5),
    "above_5_8": (
        rule_c_people("emp", 5)
        + rule_c_people("ctr", 3, "contractor")
        + rule_c_capabilities("emp", 5)
        + rule_c_learners("emp", 5)
        + rule_c_learners("ctr", 3)
    ),
    "cross_only": (
        rule_c_people("emp", 9)
        + rule_c_capabilities("emp", 9)
        + rule_c_capabilities("capo", 3)
        + rule_c_learners("emp", 6)
    ),
    "band_only": (
        rule_c_people("emp", 6)
        + rule_c_capabilities("emp", 6)
        + rule_c_capabilities("capo", 3)
        + rule_c_learners("emp", 6)
    ),
}
# case: (career people, learners, hours) for the single Consultant row.
RULE_C_EXPECTED = {
    "hidden_9_6": (9, None, None),
    "shown_10_5": (10, 5, 10),
    "above_5_8": (5, None, None),
    "cross_only": (12, None, None),
    "band_only": (9, None, None),
}
RULE_C_RUNNER = r"""
import { PGlite } from 'PGLITE_URL';
const db = new PGlite();
await db.exec(process.env.SETUP_SQL);
const out = {};
for (const [name, sql] of Object.entries(JSON.parse(process.env.RULE_C_CASES))) {
  await db.exec('begin;' + process.env.RULE_C_RESET + sql);
  out[name] = (await db.query(process.env.PROJECTION_SQL)).rows;
  await db.exec('rollback;');
}
process.stdout.write(JSON.stringify(out));
await db.close();
""".replace("PGLITE_URL", module.as_uri())
rule_c_run = subprocess.run(
    ["node", "--input-type=module", "-e", RULE_C_RUNNER],
    env={
        **os.environ,
        "SETUP_SQL": seed,
        "PROJECTION_SQL": query,
        "RULE_C_RESET": RULE_C_RESET,
        "RULE_C_CASES": json.dumps(RULE_C_CASES),
    },
    capture_output=True,
    text=True,
    encoding="utf-8",
    check=False,
)
if rule_c_run.returncode:
    raise SystemExit(rule_c_run.stderr or rule_c_run.stdout)
rule_c = json.loads(rule_c_run.stdout)
for case, (people, learners, hours) in RULE_C_EXPECTED.items():
    rows = {row["slice_key"]: row["payload"] for row in rule_c[case]}
    assert rows["agg_career_level_readiness"][0]["people"] == people, (
        case,
        rows["agg_career_level_readiness"],
    )
    assert rows["agg_interventions_learning_by_level"] == [
        {"management_level": "Consultant", "learners": learners, "hours": hours}
    ], (case, rows["agg_interventions_learning_by_level"])
print(
    "SG skills/learning checks passed: 10 slices, SG isolation, null suppression, failure caps, "
    f"rule C 5 cases; max record {max(sizes)} bytes"
)
