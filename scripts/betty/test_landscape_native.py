"""Exercise native Landscape SELECT projections using isolated synthetic PGlite data.

Set PGLITE_MODULE_PATH to the installed @electric-sql/pglite/dist/index.js.
No source database, source files, or live imports are changed.
"""

import json
import os
import re
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
NAMES = {
    f"agg_sg_landscape_{name}"
    for name in (
        "career",
        "md_ratio",
        "role_demand",
        "sup_org",
        "contractor",
        "content",
        "retention",
    )
}
entries = yaml.safe_load(
    (ROOT / "scripts/betty/dashboard_tables.yaml").read_text(encoding="utf-8")
)["tables"]
queries = {
    entry["name"].removeprefix("agg_sg_landscape_"): entry["query"]
    for entry in entries
    if entry["name"] in NAMES
}
assert len(queries) == 7
assert all(";" not in query for query in queries.values())
module = Path(os.environ["PGLITE_MODULE_PATH"]).resolve().as_uri()
runner = r"""
import { PGlite } from 'PGLITE_URL';
const db=new PGlite();
const queries=JSON.parse(process.env.LANDSCAPE_QUERIES);
await db.exec(`
create schema betty_workforce;
create table betty_workforce.people_current(person_id text,country_code text,worker_type text,management_level text,career_level text,source_row_payload jsonb,source_row_id text,source_file_id text,hire_date date);
create table betty_workforce.raw_workbook_rows(raw_row_id text,source_file_id text,source_row_payload jsonb);
create table betty_workforce.workforce_industry_clusters(person_id text,leadership_cluster text);
create table betty_workforce.source_files(source_file_id text,source_family text);
create table betty_workforce.person_skills(person_id text);
create table betty_workforce.learning_enrolments(person_id text);
create table betty_workforce.contingent_assignments(country_code text,status text,snapshot_date date,current_end_date date,service_group text);
create table betty_workforce.market_sources(market_source_id text,source_country text);
create table betty_workforce.market_companies(market_company_id text,company_sector_tag text);
create table betty_workforce.sector_classifications(job_posting_id text,priority_sector text);
create table betty_workforce.job_postings(job_posting_id text,market_source_id text,market_company_id text,job_title_normalized text,job_title_raw text,role_family text,job_posted_date date,synthetic_data_flag boolean,job_status text);
insert into betty_workforce.source_files values('f','employee_headcount');
insert into betty_workforce.market_sources values('sg','SG'),('th','TH');
insert into betty_workforce.market_companies values('company','MNC Clients');
`);
const read=async()=>Object.fromEntries(await Promise.all(Object.entries(queries).map(async([k,q])=>[k,(await db.query(q)).rows])));
const empty=await read();
await db.exec(`
insert into betty_workforce.people_current
select 'private-'||i,'SG','employee',case when i<=5 then '1-Managing Director' else '11-Analyst' end,null,
jsonb_build_object('Reinvention Partner Level 1','Partner','Management Level Group',case when i<=5 then 'Managing Director' else 'Analyst' end,
'Employee Type','Regular','Industry','Technology','Supervisory Organization Level 3','Org Three','Supervisory Organization Level 4','Org Four',
'Key Talent Indicator','Yes','Mobility Details GCP Flag (Current)','No','Mobility Program (Current)','Programme'),null,'f',current_date-interval '3 years'
from generate_series(1,10) i;
insert into betty_workforce.workforce_industry_clusters select person_id,'MNC' from betty_workforce.people_current;
insert into betty_workforce.workforce_industry_clusters select person_id,'HMPS' from betty_workforce.people_current;
insert into betty_workforce.person_skills select person_id from betty_workforce.people_current;
insert into betty_workforce.learning_enrolments select person_id from betty_workforce.people_current;
insert into betty_workforce.contingent_assignments select 'SG','Active','2026-10-01',date '2026-10-01'+(i%3)*30+15,'Group Large' from generate_series(1,15) i;
insert into betty_workforce.contingent_assignments values('SG','Active','2026-10-01','2026-09-30','Expired'),('SG','Inactive','2026-10-01',null,'Inactive'),('SG','Active','2026-09-01',null,'Old snapshot');
insert into betty_workforce.job_postings select 'j'||i,'sg','company','Engineer',null,'Engineering',date '2026-10-31'-case when i<=5 then 0 else 31 end,false,'open' from generate_series(1,10) i;
`);
const boundary5=await read();
await db.exec('begin');
await db.exec(`
insert into betty_workforce.people_current select 'foreign'||i,'TH','employee','1-Managing Director',null,'{}',null,'f',null from generate_series(1,10)i;
insert into betty_workforce.contingent_assignments select 'TH','Active','2030-01-01',null,'Foreign' from generate_series(1,10);
insert into betty_workforce.job_postings select 'foreign'||i,'th','company','Foreign',null,'Foreign','2030-01-01',false,'open' from generate_series(1,10)i;
`);
const foreign=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`update betty_workforce.people_current set management_level='13-Associate',source_row_payload=source_row_payload||'{"Supervisory Organization Level 3":"PRIVATE SMALL","Key Talent Indicator":"PRIVATE SMALL","Employee Type":"PRIVATE SMALL","Industry":"PRIVATE SMALL"}' where person_id='private-1';
update betty_workforce.people_current set source_row_payload=source_row_payload||'{"Management Level Group":"Analyst"}' where person_id='private-1';
insert into betty_workforce.contingent_assignments values('SG','Active','2026-10-01','2026-10-20','PRIVATE SMALL');
insert into betty_workforce.job_postings select 'tiny'||i,'sg','company','PRIVATE SMALL',null,'PRIVATE SMALL','2026-10-31',false,'open' from generate_series(1,4)i;
`);
const boundary4=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.job_postings select 'new'||i,'sg','company','New role',null,'Engineering','2026-10-31',false,'open' from generate_series(1,5)i;`);
const mixedPrior=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`delete from betty_workforce.job_postings where job_posted_date<'2026-10-01';`);
const snapshot=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`delete from betty_workforce.person_skills where person_id='private-10';`);
const contentComplement=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`update betty_workforce.people_current set source_row_payload=source_row_payload||jsonb_build_object('Supervisory Organization Level 3',repeat('"\\界',100000));`);
let sizeError='';try { await db.query(queries.sup_org); }catch(e){sizeError=e.message;}
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.people_current
select 'pooled-'||i,'SG','employee','11-Analyst',null,jsonb_build_object('Supervisory Organization Level 3',case when i<=3 then 'Small A' else 'Small B' end,'Key Talent Indicator',case when i<=3 then 'Small A' else 'Small B' end),null,'f',null
from generate_series(1,6)i;`);
const pooledSix=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.people_current
select 'big-'||i,'SG','employee','6-Senior Manager',null,'{"Employee Type":"Regular","Industry":"Technology"}',null,'f',current_date-interval '3 years'
from generate_series(1,5)i;
insert into betty_workforce.workforce_industry_clusters select 'big-'||i,'BIG' from generate_series(1,5)i;`);
const sectorSpecific=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.contingent_assignments values('SG','Active','2026-10-01',null,'Group Large');`);
const contractorComplement=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`update betty_workforce.people_current set source_row_id=person_id,source_row_payload=source_row_payload-'Reinvention Partner Level 1'-'Management Level Group' where person_id in (select 'private-'||i from generate_series(1,5)i);
insert into betty_workforce.raw_workbook_rows select 'private-'||i,'f','{"Reinvention Partner Level 1":"Partner","Management Level Group":"Managing Director"}' from generate_series(1,5)i;`);
const mdFallback=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`truncate betty_workforce.people_current,betty_workforce.workforce_industry_clusters;
insert into betty_workforce.people_current
select 'cross-'||i,'SG','employee',case when i<=6 then '1-Managing Director' when i<=9 then '11-Analyst' else '6-Senior Manager' end,null,
jsonb_build_object('Employee Type','Regular','Industry','Technology','Supervisory Organization Level 3',case when i<=6 then 'A' when i<=9 then 'B' else 'C' end,'Key Talent Indicator',case when i<=6 then 'A' when i<=9 then 'B' else 'C' end),null,'f',current_date-interval '3 years'
from generate_series(1,12)i;
insert into betty_workforce.workforce_industry_clusters select 'cross-'||i,case when i<=5 then 'HMPS' else 'MNC' end from generate_series(1,12)i;
truncate betty_workforce.job_postings;
insert into betty_workforce.market_companies values('hps','Health & Public Service');
insert into betty_workforce.job_postings select 'cross-'||i,'sg',case when i<=5 then 'hps' else 'company' end,case when i<=6 then 'A' when i<=9 then 'B' else 'C' end,null,'Family','2026-10-31',false,'open' from generate_series(1,12)i;`);
const crossScope=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`update betty_workforce.people_current set source_row_payload=source_row_payload-'Supervisory Organization Level 3'-'Key Talent Indicator' where person_id='private-1';`);
const blankCoverage=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`truncate betty_workforce.people_current,betty_workforce.workforce_industry_clusters;
insert into betty_workforce.people_current
select 'overlap-'||i,'SG','employee','11-Analyst',null,'{"Employee Type":"Regular","Industry":"Technology","Supervisory Organization Level 3":"A","Key Talent Indicator":"Yes"}',null,'f',current_date-interval '3 years' from generate_series(1,20)i;
insert into betty_workforce.workforce_industry_clusters select 'overlap-'||i,'HMPS' from generate_series(1,10)i;
insert into betty_workforce.workforce_industry_clusters select 'overlap-'||i,'MNC' from generate_series(2,11)i;`);
const overlap=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.workforce_industry_clusters select person_id,'BIG' from betty_workforce.people_current;
update betty_workforce.people_current set management_level='13-Associate',source_row_payload=source_row_payload||'{"Supervisory Organization Level 3":"Tiny","Key Talent Indicator":"Tiny"}' where person_id='private-1';`);
const identicalScopesTiny=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.contingent_assignments select 'SG','Inactive','2026-11-01',null,'Newest inactive' from generate_series(1,5);`);
const newestInactive=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.contingent_assignments select 'SG','Active','2026-12-01','2026-11-30','Newest expired' from generate_series(1,5);`);
const newestExpired=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.sector_classifications select 'j1','MNC Clients' from generate_series(1,5);`);
const duplicateClassification=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`insert into betty_workforce.job_postings values('one-posting','sg','company','PRIVATE REPEATED ROLE',null,'Private family','2026-10-31',false,'open');
insert into betty_workforce.sector_classifications select 'one-posting','MNC Clients' from generate_series(1,5);`);
const singletonDuplicateClassification=await read();
await db.exec('rollback');
await db.exec('begin');
await db.exec(`truncate betty_workforce.job_postings,betty_workforce.sector_classifications;
insert into betty_workforce.job_postings select 'overlap-role-'||i,'sg','company','Overlap role',null,'Family','2026-10-31',false,'open' from generate_series(1,20)i;
insert into betty_workforce.sector_classifications select 'overlap-role-'||i,'Health & Public Service' from generate_series(1,10)i;
insert into betty_workforce.sector_classifications select 'overlap-role-'||i,'Banking-Insurance-GLC' from generate_series(1,9)i;`);
const roleSubsetDifference=await read();
await db.exec('rollback');
process.stdout.write(JSON.stringify({empty,boundary5,foreign,boundary4,mixedPrior,snapshot,contentComplement,sizeError,pooledSix,sectorSpecific,contractorComplement,mdFallback,crossScope,blankCoverage,overlap,identicalScopesTiny,newestInactive,newestExpired,duplicateClassification,singletonDuplicateClassification,roleSubsetDifference}));
await db.close();
""".replace("PGLITE_URL", module)
result = subprocess.run(
    ["node", "--input-type=module", "-e", runner],
    env={**os.environ, "LANDSCAPE_QUERIES": json.dumps(queries)},
    capture_output=True,
    text=True,
    encoding="utf-8",
)
if result.returncode:
    raise SystemExit(result.stderr or result.stdout)
got = json.loads(result.stdout)
checks = 0


def check(condition: bool) -> None:
    global checks
    assert condition
    checks += 1


def rows(scenario: str, query: str, **filters: object) -> list[dict]:
    return [
        row
        for row in got[scenario][query]
        if not row["scope_marker"]
        and all(row[key] == value for key, value in filters.items())
    ]


check(
    {
        key: [{k: v for k, v in row.items() if k != "snapshot_at"} for row in values]
        for key, values in got["boundary5"].items()
    }
    == {
        key: [{k: v for k, v in row.items() if k != "snapshot_at"} for row in values]
        for key, values in got["foreign"].items()
    }
)
for name, values in got["empty"].items():
    markers = [row for row in values if row["scope_marker"]]
    check(
        {row["sector_scope"] for row in markers}
        == (
            {"all"}
            if name in {"md_ratio", "contractor", "content"}
            else {"all", "hps", "mnc", "big"}
        )
    )
    check(all(row["snapshot_at"] and row["withheld"] for row in markers))
    check(len({row["snapshot_at"] for row in values}) == 1)
    # A newer empty-scope marker replaces every older keyed category in that scope.
    old_rows = [
        dict(row, snapshot_at="2000-01-01T00:00:00.000000Z")
        for row in got["boundary5"][name]
    ]
    combined = old_rows + values
    latest = (
        max(row["snapshot_at"] for row in combined if row["sector_scope"] == "big")
        if name not in {"md_ratio", "contractor", "content"}
        else max(row["snapshot_at"] for row in combined)
    )
    check(
        not [
            row
            for row in combined
            if row["snapshot_at"] == latest
            and not row["scope_marker"]
            and row["sector_scope"] == "big"
        ]
        if name not in {"md_ratio", "contractor", "content"}
        else True
    )
check(rows("empty", "career") == [])
check(rows("empty", "contractor") == [])
check(
    all(
        row["count"] is None and row["people"] is None
        for row in rows("empty", "content")
    )
)
check(
    [
        r["current_count"]
        for r in rows("boundary5", "career", sector_scope="all", metric="career")
    ]
    == [5, 5]
)
check(
    all(r["current_count"] == 10 for r in rows("boundary5", "career", metric="tenure"))
)
check(all(r["headcount"] == 10 for r in rows("boundary5", "sup_org")))
check(all(r["headcount"] == 10 for r in rows("boundary5", "retention")))
md = rows("boundary5", "md_ratio")[0]
check(
    (md["md_count"], md["non_md_count"], md["total_hc"], md["md_to_non_md"])
    == (5, 5, 10, "1.0")
)
check(all(r["count"] == 10 and r["people"] == 10 for r in rows("boundary5", "content")))
check(rows("boundary5", "contractor", metric="active_total")[0]["count"] == 15)
check(rows("boundary5", "contractor", metric="ending90")[0]["count"] == 15)
check(all(r["count"] == 5 for r in rows("boundary5", "contractor", metric="end_band")))
check(all(r["as_of"] == "2026-10-01" for r in rows("boundary5", "contractor")))
check(
    all(
        r["role_count"] == 5 and r["trend_status"] == "trend"
        for r in rows("boundary5", "role_demand")
    )
)
check(
    all(
        r["period_start"]
        == ("2026-10-02" if r["period"] == "current" else "2026-09-02")
        for r in rows("boundary5", "role_demand")
    )
)
check("PRIVATE SMALL" not in json.dumps(got["boundary4"]))
for query, cell in (
    ("career", "current_count"),
    ("sup_org", "headcount"),
    ("retention", "headcount"),
    ("contractor", "count"),
):
    affected = rows("boundary4", query)
    check(any(r["pooled"] and r[cell] is None for r in affected))
    # Complement suppression prevents companion totals revealing the small pool.
    check(all(r[cell] is None for r in affected))
check(
    all(
        r["md_count"] is None
        and r["non_md_count"] is None
        and r["total_hc"] is None
        and r["md_share"] is None
        and r["md_to_non_md"] is None
        for r in rows("boundary4", "md_ratio")
    )
)
check(all(r["role_count"] is None for r in rows("boundary4", "role_demand")))
check(
    all(
        r["role_count"] is None and r["trend_status"] == "withheld"
        for r in rows("mixedPrior", "role_demand", role="New role")
    )
)
check(
    all(
        r["trend_status"] == "snapshot" and r["role_count"] == 5
        for r in rows("snapshot", "role_demand", period="current")
    )
)
check(
    all(
        r["role_count"] is None for r in rows("snapshot", "role_demand", period="prior")
    )
)
check(rows("contentComplement", "content", metric="person_skills")[0]["count"] is None)
check("Landscape record exceeds safe size" in got["sizeError"])
check(
    rows(
        "pooledSix",
        "sup_org",
        sector_scope="all",
        level="Level 3",
        org_unit="Other (<5 each)",
    )[0]["headcount"]
    is None
)
check(
    rows(
        "pooledSix",
        "retention",
        sector_scope="all",
        signal="Key Talent Indicator",
        value="Other (<5 each)",
    )[0]["headcount"]
    is None
)
check(
    "Small A" not in json.dumps(got["pooledSix"])
    and "Small B" not in json.dumps(got["pooledSix"])
)
check(
    rows(
        "sectorSpecific",
        "career",
        sector_scope="all",
        metric="career",
        label="Senior Mgr",
    )[0]["current_count"]
    == 5
)
check(
    rows(
        "sectorSpecific",
        "career",
        sector_scope="big",
        metric="career",
        label="Senior Mgr",
    )[0]["current_count"]
    == 5
)
check(
    rows(
        "sectorSpecific",
        "career",
        sector_scope="mnc",
        metric="career",
        label="Senior Mgr",
    )
    == []
)
check(
    rows("sectorSpecific", "career", sector_scope="hps", metric="employee_type")[0][
        "current_count"
    ]
    == 10
)
check(all(row["count"] is None for row in rows("contractorComplement", "contractor")))
check(rows("mdFallback", "md_ratio")[0]["md_count"] == 5)
for query, cell in (
    ("career", "current_count"),
    ("sup_org", "headcount"),
    ("retention", "headcount"),
    ("role_demand", "role_count"),
):
    check(all(row[cell] is None for row in rows("crossScope", query)))
for scenario in ("blankCoverage", "overlap", "identicalScopesTiny"):
    for query, cell in (("sup_org", "headcount"), ("retention", "headcount")):
        check(all(row[cell] is None for row in rows(scenario, query)))
check(all(row["current_count"] is None for row in rows("overlap", "career")))
check(
    all(
        row["current_count"] is None and row["percent"] is None
        for row in rows("identicalScopesTiny", "career")
    )
)
for scenario, date in (
    ("newestInactive", "2026-11-01"),
    ("newestExpired", "2026-12-01"),
):
    contractor_rows = rows(scenario, "contractor")
    check({row["metric"] for row in contractor_rows} == {"active_total", "ending90"})
    check(
        all(
            row["as_of"] == date and row["count"] is None and row["withheld"]
            for row in contractor_rows
        )
    )
check(
    all(
        row["role_count"] == 5 for row in rows("duplicateClassification", "role_demand")
    )
)
check(
    "PRIVATE REPEATED ROLE"
    not in json.dumps(got["singletonDuplicateClassification"]["role_demand"])
)
check(
    all(
        row["role_count"] is None
        for row in rows("singletonDuplicateClassification", "role_demand")
    )
)
check(
    all(
        row["role_count"] is None and row["withheld"]
        for row in rows("roleSubsetDifference", "role_demand")
    )
)
for scenario in (
    "empty",
    "boundary5",
    "foreign",
    "boundary4",
    "mixedPrior",
    "snapshot",
    "contentComplement",
    "pooledSix",
    "sectorSpecific",
    "contractorComplement",
    "mdFallback",
    "crossScope",
    "blankCoverage",
    "overlap",
    "identicalScopesTiny",
    "newestInactive",
    "newestExpired",
    "duplicateClassification",
    "singletonDuplicateClassification",
    "roleSubsetDifference",
):
    for query_rows in got[scenario].values():
        for row in query_rows:
            check(row["country_code"] == "SG")
            check(len(json.dumps(row, ensure_ascii=False)) < 100000)
            serialized = {
                f"00000000-0000-0000-0000-{i:012d}": value
                for i, value in enumerate(row.values())
                if value is not None
            }
            check(
                len(json.dumps(serialized, ensure_ascii=False).encode("utf-8")) < 100000
            )
            check(
                bool(
                    re.fullmatch(
                        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z",
                        row["snapshot_at"],
                    )
                )
            )
            check(
                not {
                    "person_id",
                    "client_name",
                    "source_row_payload",
                    "source_row_id",
                }.intersection(row)
            )
            check("private-" not in json.dumps(row))
print(f"{checks} checks passed")
