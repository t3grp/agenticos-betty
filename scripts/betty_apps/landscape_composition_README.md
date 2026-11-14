# Landscape composition query

One keyed record covers each current SG, TH, ID, or MY country and the `all`, `hps`, `mnc`, or `big` scope. Six JSON arrays preserve the source fields. Empty arrays mean no source rows, not zero workforce.

The `all` scope reads the country-count, service-line, worker-type, and industry-cluster rollups. Sector workforce counts use the source `EXISTS` cluster filter; industry clusters still use their stored rollup, including text `source_trace` and human-review flags. Role and job-family groups use the source `people_current` queries, including country-name exclusions, trimmed labels, fallbacks, and denominator rules. Duplicate cluster rows cannot multiply people.

Suppression: `headcount`, `count` and `rent_signal_count` are null when they are under 5. A share is null when its count is null. Denominators stay raw, so a visible share and its count together reveal the raw denominator, within rounding. The importer omits null cells, and this query entry is never pruned. Before the first import with this rule, delete the existing rows of `agg_landscape_composition`. This cleanup is manual.

Source contract: [query dispatch](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/dashboard-queries.ts), [rollups](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/repositories/dashboard-rollups.ts), and [sector scope](https://github.com/t3grp/Betty/blob/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty/sector-query-scope.ts).

Run `PGLITE_MODULE_PATH=/tmp/trim-job-family-sql/node_modules/@electric-sql/pglite/dist/index.js python3 scripts/betty/test_landscape_composition.py`. Set `PGLITE_MODULE_PATH` to the installed `@electric-sql/pglite/dist/index.js` on other hosts. Fixtures exercise the actual importer JSON conversion and stable-key functions. They produce 8 keyed rows; the largest converted record was 3,553 bytes. No source database is queried, so live record sizes remain unmeasured.
