# M3 skills manifest (/readiness, /skills-gap, /reskilling)

One binding, `skills_readiness`, reads `Betty · dashboard_skills_readiness_rollup`. No new SQL: the table is already
in `scripts/betty/dashboard_tables.yaml` (replace mode) and the importer already sends it. Nothing is imported by this change.

- Source: t3grp/Betty `a62994725d609342a580dde06ed108c5a2e61f61`, `betty-next/lib/betty/repositories/dashboard-rollups.ts` `fetchSkillsReadinessRows`; ORM columns in `betty-next/lib/betty/orm/schema/dashboard-rollups.ts`.
- Fields: 34 source columns, identity mapping (page label = column). Order: `sort_order` asc. Limit 1000.
- Scope: all-scope rows have `country_code` NULL, not `'ALL'`. The binding has no filter, so it keeps them. Page code must treat NULL as the all scope.
- Sector: the source returns no rows for sector-scoped requests. Sector panels show "not available", never zero.
- Nulls are meaningful: `readiness_score` NULL = not measured (no classified demand). A `0` is a measured zero. Do not coerce either.
- Not bound: `classification_confidence`, `classification_rule_version`, `classification_rationale`, `evidence_confidence_score`. Not bound: `readiness_pillars`, `readiness_rule_settings`, `readiness_rule_outcomes` (draft rule configuration, pending review; readiness-pillar work is out of this PR).

## M3 skills panels not covered by this binding

`fetchSkillsModule` (`dashboard-modules.ts`) also feeds panels this binding does not read. Their source already exists in
`dashboard_tables.yaml` or is a separate read. They are provisional for /readiness, /skills-gap and /reskilling until bound:

- Learning capability (`dashboard_learning_capability_rollup`), career-level readiness, skill breadth, capability adjacency,
  skills at risk, evidence source mix (`agg_*` entries), learning completion (`agg_learning_completion_*`), pyramid, role families.
- Scenarios, world requirements, insights and DDSS demand come from other reads and are not part of this contract.
- Readiness pillars and rule outcomes: draft, pending review (see above).

Render these as "not available", never zero.

Run: `PGLITE_MODULE_PATH=/path/to/@electric-sql/pglite/dist/index.js python3 scripts/betty/test_skills_composition.py`

The test checks the manifest against the source column list, rejects a filter that would drop the all-scope rows, runs the binding projection in PGlite over the fixture, and runs the importer's conversion and size helpers. Fixture rows are synthetic (`fixtures/skills_composition.json`); no live data was read.

Rollback: delete `skills_app_bindings.json`, `fixtures/skills_composition.json`, this README and `test_skills_composition.py`. Nothing else depends on them.
