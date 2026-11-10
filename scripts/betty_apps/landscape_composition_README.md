# Landscape composition query

One keyed record covers each current SG, TH, ID, or MY country and the `all`, `hps`, `mnc`, or `big` scope. Six JSON arrays preserve the source fields. Empty arrays mean no source rows, not zero workforce.

The `all` scope reads the country-count, service-line, worker-type, and industry-cluster rollups. Sector workforce counts use the source `EXISTS` cluster filter; industry clusters still use their stored rollup, including text `source_trace` and human-review flags. Role and job-family groups use the source `people_current` queries, including country-name exclusions, trimmed labels, fallbacks, and denominator rules. Duplicate cluster rows cannot multiply people.

Source contract: [pinned Betty source snapshot](https://github.com/t3grp/Betty/tree/a62994725d609342a580dde06ed108c5a2e61f61/betty-next/lib/betty), especially `dashboard-queries.ts`, `dashboard-rollups.ts`, and `sector-query-scope.ts`.

Run `python3 scripts/betty/test_landscape_composition.py`. Fixtures exercise the actual importer JSON conversion and stable-key functions. They produced 8 keyed rows; the largest converted record was 3,462 bytes. Import limits fail without truncation. No source database was queried, so live record sizes remain unmeasured.
