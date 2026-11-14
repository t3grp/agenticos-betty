# Dashboard metrics by sector

`Betty · agg_dashboard_metrics_by_sector` exposes the six counts returned by
Betty's `fetchMetrics(country, sector)` for the four accepted country codes
(`SG`, `TH`, `MY`, `ID`) and four sector scopes. `MY` remains accepted for
existing-row compatibility, though it is not selectable in the current
in-scope country list. Its 96 rows are four countries × four scopes × six
metrics. The table contains aggregate counts only; it has no person-level
records or synthetic regional total.

The reference is [`fetchMetrics` at Betty commit
`a62994725d609342a580dde06ed108c5a2e61f61`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/dashboard-queries.ts).
The country domain is [`COUNTRY_CODES`](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/src/contracts/country.ts).
People use employee rows and `EXISTS` against `workforce_industry_clusters`
(`hps` maps to `HMPS`). Posting counts use the source's classification, company
tag, then `Other` precedence and count distinct posting IDs. `market_trends`
intentionally repeats the source's posting count.

The importer's read-only query runs against the current source snapshot. A
missing source table or query error remains an import failure. A valid count
with no matching rows is zero. Zero is under 5, so the SQL returns null for it,
and the importer sends that cell as null. A count of 5 or more is kept as is. The page
shows a null count as `<5`. The local PGlite fixture compares every
country/scope result with the source query shape and checks duplicate joins,
employee filtering, country isolation, the 4/5 boundary, and missing-source
failure. Run it with
`PGLITE_MODULE_PATH=/path/to/pglite/dist/index.js python3 scripts/betty/test_dashboard_metrics_by_sector.py`.

The importer sends null cells, so a rerun clears an old raw count in each row the
source still returns. A keyed row whose source row has gone persists, because query
entries are never pruned; only replace-mode tables are. Delete such a row by hand if it
holds raw counts. This cleanup is manual.

Rollback is to remove only the `agg_dashboard_metrics_by_sector` entry from
`scripts/betty/dashboard_tables.yaml`; no source data or pipeline is changed.
