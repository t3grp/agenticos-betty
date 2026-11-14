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
missing source table or query error remains an import failure; only a valid
count with no matching rows is zero. The local PGlite fixture compares every
country/scope result with the source query shape and checks duplicate joins,
employee filtering, country isolation, and missing-source failure. Run it with
`PGLITE_MODULE_PATH=/path/to/pglite/dist/index.js python3 scripts/betty/test_dashboard_metrics_by_sector.py`.

Rollback is to remove only the `agg_dashboard_metrics_by_sector` entry from
`scripts/betty/dashboard_tables.yaml`; no source data or pipeline is changed.
