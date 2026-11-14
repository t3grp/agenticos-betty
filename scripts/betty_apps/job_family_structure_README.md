# Job family structure table

`agg_job_family_structure` carries the Betty dashboard's job-family graph into AgenticOS Tables without exporting person rows. Its key is `[country_code, sector]`. It emits the four scopes `all`, `hps`, `mnc` and `big` for each `country_code` with employees. A `NULL` country code remains a separate unassigned-country bucket, including empty sector results. It never creates an `ALL` country row.

The source contract is [`fetchJobFamilyStructure`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/lib/betty/repositories/dashboard-rollups.ts#L515-L642) and [`peopleSectorPredicate`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/lib/betty/sector-query-scope.ts). It reads the exact source JSON keys `Job Family Group`, `Job Family` and `Job Profile`; blank profiles fall back to `job_title`. Each scope ranks 12 groups, 30 families and 40 profiles by count descending and label ascending. It folds the rest into the source's `Other Job Family Groups`, `Other Job Families` and `Other Job Profiles` buckets. Before suppression, link counts, total, and the three `startsWith('Other')` counters match the source algorithm. The sector predicate uses `EXISTS` over `workforce_industry_clusters` (`hps` → `HMPS`, `mnc` → `MNC`, `big` → `BIG`) so duplicate classifications do not inflate headcount.

The source uses PostgreSQL `btrim()`, which removes ordinary spaces; tabs and Unicode whitespace remain part of a label. The SQL fixtures cover that behavior.

Count suppression: a bucket under 5 is hidden everywhere. It feeds no link, no total and no `Other` counter. A link count sums its visible buckets, and a link with no visible bucket has no row. `total` and the three `Other` counters sum visible buckets only. Each is 0 when its category has no bucket at all, and null when every bucket in it is hidden. `partial` is true when the slice hides at least one bucket, and the pages label its total and `Other` counts `(partial)`. The top 12 groups, 30 families and 40 profiles are chosen by raw counts, so the labels folded into `Other` can depend on a hidden value. Link order uses each link's largest visible bucket.

If this table already exists in AgenticOS Tables, it lacks the new partial column. Deleting it needs COO sign-off and is not part of this PR. The importer never alters an existing table.

Install PGlite into a scratch prefix, then run the SQL fixtures with PyYAML:

```sh
npm install --prefix /tmp/trim-job-family-sql --no-save @electric-sql/pglite
PGLITE_MODULE_PATH=/tmp/trim-job-family-sql/node_modules/@electric-sql/pglite/dist/index.js \
  python3 scripts/betty/test_job_family_structure.py -v
```

For a source import, run `python scripts/betty/import_dashboard_tables.py --only agg_job_family_structure --max-agg-rows 1000` with the importer's normal source and API environment. The importer skips the whole aggregate when it exceeds 1,000 rows; it does not truncate. It also refuses an oversized record using its configured record-byte limit.

Rollback by omitting the YAML query entry. This stops future imports; keyed importer rows are not deleted by that change.
