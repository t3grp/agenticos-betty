# Job family structure table

`agg_job_family_structure` carries the Betty dashboard's job-family graph into AgenticOS Tables without exporting person rows. Its key is `[country_code, sector]`. It emits the four scopes `all`, `hps`, `mnc` and `big` for each `country_code` with employees. A `NULL` country code remains a separate unassigned-country bucket, including empty sector results. It never creates an `ALL` country row.

The source contract is [`fetchJobFamilyStructure`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/lib/betty/repositories/dashboard-rollups.ts#L515-L642) and [`peopleSectorPredicate`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/lib/betty/sector-query-scope.ts). It reads the exact source JSON keys `Job Family Group`, `Job Family` and `Job Profile`; blank profiles fall back to `job_title`. Each scope ranks 12 groups, 30 families and 40 profiles by count descending and label ascending. It folds the rest into the source's `Other Job Family Groups`, `Other Job Families` and `Other Job Profiles` buckets. Link counts, total, and the three `startsWith('Other')` counters match the source algorithm. The sector predicate uses `EXISTS` over `workforce_industry_clusters` (`hps` → `HMPS`, `mnc` → `MNC`, `big` → `BIG`) so duplicate classifications do not inflate headcount.

The source uses PostgreSQL `btrim()`, which removes ordinary spaces; tabs and Unicode whitespace remain part of a label. The SQL fixtures cover that behavior.

Count suppression: each link count, the `total`, and the three `Other` counters are null when they are under 5. A link pair with a null count still appears as a row. A visible total can differ from the sum of its visible links, and a visible total minus the visible links can reveal one hidden link. Link order follows the raw counts, so the order can hint at a hidden value. Before the first import with this rule, delete the existing rows of `agg_job_family_structure`. The importer omits null cells, and query entries are never pruned, so an old raw count can remain. This cleanup is manual.

Install PGlite into a scratch prefix, then run the SQL fixtures with PyYAML:

```sh
npm install --prefix /tmp/trim-job-family-sql --no-save @electric-sql/pglite
PGLITE_MODULE_PATH=/tmp/trim-job-family-sql/node_modules/@electric-sql/pglite/dist/index.js \
  python3 scripts/betty/test_job_family_structure.py -v
```

For a source import, run `python scripts/betty/import_dashboard_tables.py --only agg_job_family_structure --max-agg-rows 1000` with the importer's normal source and API environment. The importer skips the whole aggregate when it exceeds 1,000 rows; it does not truncate. It also refuses an oversized record using its configured record-byte limit.

Rollback by omitting the YAML query entry. This stops future imports; keyed importer rows are not deleted by that change.
