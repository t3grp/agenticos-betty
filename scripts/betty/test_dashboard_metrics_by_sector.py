#!/usr/bin/env python3
"""Compare the imported metric matrix with Betty's fetchMetrics query shape."""

import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
TABLES = ROOT / "scripts/betty/dashboard_tables.yaml"
PGLITE_MODULE = os.environ.get("PGLITE_MODULE_PATH")

NODE_FIXTURE = r"""
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href)
const db = new PGlite()
const query = process.env.METRICS_QUERY_SQL

await db.exec(`
  create schema betty_workforce;
  create table betty_workforce.people_current (
    person_id text, worker_type text, country_code text
  );
  create table betty_workforce.workforce_industry_clusters (
    person_id text, leadership_cluster text
  );
  create table betty_workforce.person_skills (person_id text, skill_id text);
  create table betty_workforce.skills (skill_id text);
  create table betty_workforce.learning_enrolments (person_id text);
  create table betty_workforce.market_sources (market_source_id text, source_country text);
  create table betty_workforce.job_postings (
    job_posting_id text, market_source_id text, market_company_id text
  );
  create table betty_workforce.market_companies (
    market_company_id text, company_sector_tag text
  );
  create table betty_workforce.sector_classifications (
    job_posting_id text, priority_sector text
  );
  insert into betty_workforce.people_current values
    ('sg-employee-hps', 'employee', 'SG'),
    ('sg-employee-mnc', 'employee', 'SG'),
    ('sg-contingent', 'contingent', 'SG'),
    ('th-employee-hps', 'employee', 'TH'),
    ('my-employee-big', 'employee', 'MY');
  insert into betty_workforce.workforce_industry_clusters values
    ('sg-employee-hps', 'HMPS'), ('sg-employee-hps', 'HMPS'),
    ('sg-employee-hps', 'MNC'), ('sg-employee-mnc', 'MNC'),
    ('th-employee-hps', 'HMPS'), ('my-employee-big', 'BIG');
  insert into betty_workforce.skills values ('skill-1'), ('skill-2'), ('skill-3'), ('skill-4');
  insert into betty_workforce.person_skills values
    ('sg-employee-hps', 'skill-1'), ('sg-employee-hps', 'skill-2'),
    ('sg-employee-mnc', 'skill-1'), ('sg-contingent', 'skill-4'),
    ('th-employee-hps', 'skill-3'), ('my-employee-big', 'skill-4');
  insert into betty_workforce.learning_enrolments values
    ('sg-employee-hps'), ('sg-employee-hps'), ('sg-employee-mnc'),
    ('sg-contingent'), ('th-employee-hps');
  insert into betty_workforce.market_sources values
    ('market-sg', 'SG'), ('market-th', 'TH'), ('market-my', 'MY'), ('market-id', 'ID');
  insert into betty_workforce.market_companies values
    ('company-hps', 'Health & Public Service'),
    ('company-mnc', 'MNC Clients'),
    ('company-big', 'Banking-Insurance-GLC'),
    ('company-other', 'Other');
  insert into betty_workforce.job_postings values
    ('sg-posting-hps', 'market-sg', 'company-other'),
    ('sg-posting-fallback', 'market-sg', 'company-mnc'),
    ('sg-posting-multi', 'market-sg', 'company-other'),
    ('th-posting-other', 'market-th', 'company-other'),
    ('my-posting-fallback', 'market-my', 'company-hps');
  insert into betty_workforce.sector_classifications values
    ('sg-posting-hps', 'Health & Public Service'),
    ('sg-posting-hps', 'Health & Public Service'),
    ('sg-posting-fallback', null),
    ('sg-posting-multi', 'Health & Public Service'),
    ('sg-posting-multi', 'Banking-Insurance-GLC');
`)

const aggregate = await db.query(query)
const countries = ['SG', 'TH', 'MY', 'ID']
const scopes = {
  all: null,
  hps: ['HMPS', 'Health & Public Service'],
  mnc: ['MNC', 'MNC Clients'],
  big: ['BIG', 'Banking-Insurance-GLC'],
}
const metrics = ['people', 'skills', 'person_skills', 'learning_enrolments', 'job_postings', 'market_trends']
assert.equal(aggregate.rows.length, countries.length * Object.keys(scopes).length * metrics.length)
assert.equal(new Set(aggregate.rows.map((row) => `${row.country_code}/${row.sector}/${row.table_name}`)).size, aggregate.rows.length)

function sourceQuery(sector) {
  const peopleSector = scopes[sector]
  const scopedPeopleCte = peopleSector
    ? `scoped_people as materialized (
        select p.person_id from betty_workforce.people_current p
         where p.worker_type = 'employee' and p.country_code = $1
           and exists (select 1 from betty_workforce.workforce_industry_clusters wic
                        where wic.person_id = p.person_id and wic.leadership_cluster = $2)
      ),`
    : ''
  const peopleSource = peopleSector ? 'scoped_people p' : 'betty_workforce.people_current p'
  const peopleWhere = peopleSector ? '' : "where p.worker_type = 'employee' and p.country_code = $1"
  const marketSector = peopleSector
    ? "and coalesce(sc.priority_sector, mc.company_sector_tag, 'Other') = $3"
    : ''
  return `with ${scopedPeopleCte}
    market_postings as materialized (
      select count(distinct jp.job_posting_id)::int as posting_count
        from betty_workforce.job_postings jp
        join betty_workforce.market_sources ms using (market_source_id)
        left join betty_workforce.market_companies mc using (market_company_id)
        left join betty_workforce.sector_classifications sc using (job_posting_id)
       where ms.source_country = $1 ${marketSector}
    )
    select table_name, count from (
      select 'people' as table_name, count(*)::int as count
        from ${peopleSource} ${peopleWhere}
      union all
      select 'skills', count(distinct sk.skill_id)::int
        from betty_workforce.person_skills ps
        join betty_workforce.skills sk using (skill_id)
        join ${peopleSource} using (person_id) ${peopleWhere}
      union all
      select 'person_skills', count(*)::int
        from betty_workforce.person_skills ps
        join ${peopleSource} using (person_id) ${peopleWhere}
      union all
      select 'learning_enrolments', count(*)::int
        from betty_workforce.learning_enrolments le
        join ${peopleSource} using (person_id) ${peopleWhere}
      union all
      select 'job_postings', posting_count from market_postings
      union all
      select 'market_trends', posting_count from market_postings
    ) metrics`
}

// The source SQL hides a count under 5 as null. The reference applies the same rule.
const shown = (value) => (value >= 5 ? value : null)
for (const country of countries) {
  for (const [sector, values] of Object.entries(scopes)) {
    const params = values ? [country, ...values] : [country]
    const reference = await db.query(sourceQuery(sector), params)
    const expected = Object.fromEntries(reference.rows.map((row) => [row.table_name, shown(Number(row.count))]))
    const actual = Object.fromEntries(aggregate.rows
      .filter((row) => row.country_code === country && row.sector === sector)
      .map((row) => [row.table_name, row.count === null ? null : Number(row.count)]))
    assert.deepEqual(actual, expected, `${country}/${sector}`)
  }
}

// The fixture is small, so every count is under 5 and reads as null.
const count = (country, sector, metric) => {
  const value = aggregate.rows.find(
    (row) => row.country_code === country && row.sector === sector && row.table_name === metric
  ).count
  return value === null ? null : Number(value)
}
assert.equal(count('SG', 'all', 'people'), null)
assert.equal(count('SG', 'hps', 'people'), null)
assert.equal(count('SG', 'hps', 'skills'), null)
assert.equal(count('SG', 'all', 'person_skills'), null)
assert.equal(count('SG', 'all', 'learning_enrolments'), null)
assert.equal(count('SG', 'all', 'job_postings'), null)
assert.equal(count('SG', 'hps', 'job_postings'), null)
assert.equal(count('SG', 'mnc', 'job_postings'), null)
assert.equal(count('SG', 'big', 'job_postings'), null)
assert.equal(count('TH', 'hps', 'people'), null)
assert.equal(count('TH', 'mnc', 'people'), null)
assert.equal(count('TH', 'mnc', 'job_postings'), null)
assert.equal(count('ID', 'all', 'people'), null)

// Boundary: a count of 4 is hidden and a count of 5 is shown.
const thAllLearning = async () => {
  const { rows } = await db.query(query)
  return rows.find((row) => row.country_code === 'TH' && row.sector === 'all' && row.table_name === 'learning_enrolments').count
}
await db.exec(`insert into betty_workforce.learning_enrolments values ('th-employee-hps'), ('th-employee-hps'), ('th-employee-hps')`)
assert.equal(await thAllLearning(), null)
await db.exec(`insert into betty_workforce.learning_enrolments values ('th-employee-hps')`)
assert.equal(await thAllLearning(), 5)

await db.exec('drop table betty_workforce.market_companies')
await assert.rejects(() => db.query(query), /market_companies/)
await db.close()
console.log('dashboard metrics by sector SQL fixtures passed')
"""


def main() -> int:
    config = yaml.safe_load(TABLES.read_text())
    entries = [
        table for table in config["tables"] if table["name"] == "agg_dashboard_metrics_by_sector"
    ]
    assert len(entries) == 1, "expected exactly one agg_dashboard_metrics_by_sector query"
    entry = entries[0]
    assert entry["key"] == ["country_code", "sector", "table_name"]
    assert len(entry["query"].splitlines()) > 1
    if not PGLITE_MODULE:
        raise SystemExit("Set PGLITE_MODULE_PATH to @electric-sql/pglite/dist/index.js")
    module = Path(PGLITE_MODULE)
    if not module.is_file():
        raise SystemExit(f"PGlite module not found: {module}")
    result = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_FIXTURE],
        env={**os.environ, "PGLITE_MODULE_PATH": str(module), "METRICS_QUERY_SQL": entry["query"]},
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode:
        raise AssertionError(
            f"PGlite failed ({result.returncode}):\n{result.stderr}\n{result.stdout}"
        )
    print(result.stdout, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
