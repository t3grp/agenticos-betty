# Betty dashboard tables (AgenticOS Tables)

The dashboard data lives in AgenticOS's own Tables feature, one virtual table per source table, named
`Betty · <table>`, visibility `org`. No Postgres schema is added. `scripts/betty/import_dashboard_tables.py`
copies them from a betty-next `betty_workforce` database (read only); the list is
`scripts/betty/dashboard_tables.yaml`.

Each YAML entry has `key:` (the source primary key; `people_current` uses `person_id`) or `mode: replace`
(16 tables and views with no primary key: rows keyed by a content hash, records whose source row is gone are
deleted after the load). A rerun updates changed rows in place and creates no duplicates; keyed tables do not
delete rows removed at the source.

Limits: the importer reads `TABLES_MAX_RECORDS_PER_TABLE`, `TABLES_MAX_STORAGE_BYTES_PER_ORGANIZATION` and
`TABLES_MAX_RECORD_BYTES` (defaults match `backend/app/core/config.py`), so run it with the API's own values.
It skips a table over a limit, does not send a record over the record limit, and prints an estimated JSON size
per table. When a quota stops a table, every unsent row is counted "not written"; the summary adds up
(source = written + unchanged + failed + too_large + skipped + not written) and the exit code is 1.
`raw_workbook_rows` and `kb_*` are not imported (the knowledge base covers them).

## Aggregates (`query:` entries)
The dashboard needs numbers, not one row per person, posting or enrolment. These 14 raw tables are therefore
not imported: `people`, `people_current`, `person_skills`, `learning_enrolments`, `job_postings`,
`job_posting_skills`, `skill_evidence_signals`, `market_sources`, `market_companies`, `sector_classifications`,
`data_quality_findings`, `dashboard_person_capability_rollup`, `workforce_industry_clusters`, `role_skill`.
Panels that read them live in betty-next get an `agg_*` table instead: an entry with `query:` (one SELECT over
`betty_workforce`, run in the importer's read-only transaction) plus `key:`. Table `Betty · agg_<name>`, country
`ALL` = all countries. An aggregate over `--max-agg-rows` (5000) rows is skipped and reported; `--dry-run` prints each count.
A query that fails (a wrong column, say) is reported `FAILED` for that entry; the run carries on and exits 1 at the end.
Tenure bands are computed against the import date; rerun to refresh.

| Panel (betty-next function) | Reads | Agg table | Source tables |
|---|---|---|---|
| Learning completion daily / coverage / period summary | | `agg_learning_completion_daily`, `_coverage`, `_monthly` (period distinct learners are exact for whole months only) | learning_enrolments, people_current |
| Career-level readiness | | `agg_career_level_readiness` | dashboard_person_capability_rollup |
| Skill breadth | | `agg_skill_breadth` | dashboard_person_capability_rollup |
| Capability adjacency | | `agg_capability_adjacency` | dashboard_person_capability_rollup |
| Skills at risk | | `agg_skills_at_risk` | dashboard_person_capability_rollup |
| Evidence source mix | | `agg_evidence_source_mix` | skill_evidence_signals, people |
| Market posting total, sector-filtered | | `agg_market_posting_total_by_sector` | job_postings, market_sources, market_companies, sector_classifications |
| Market source freshness | | `agg_market_source_by_sector` (newest six per country and HPS/MNC/BIG scope, plus a separate all-sector top six) | job_postings, market_sources, market_companies, sector_classifications |
| Sector pulse | | `agg_sector_pulse` | same four |
| Quadrant (market demand vs supply) | | `agg_market_skill_demand` (country plus `ALL`; all/HPS/MNC/BIG scopes; supply sums per-skill people counts into capability keys; top 8 demand capabilities then top 5 displayed per scope) | job_posting_skills, job_postings, market_sources, market_companies, sector_classifications, person_skills, people_current, workforce_industry_clusters, skills |
| Data quality | | `agg_data_quality_by_source_family` | source_files, data_quality_findings, data_quality_checks |
| Career pyramid | | `agg_career_pyramid` | people_current, job_postings, market_sources |
| Demographics: tenure bands | | `agg_tenure_mix` | people_current, source_files |
| Workforce mix by leadership cluster and level | | `agg_workforce_sector_mix` (counts by `people_current` country and worker type, leadership cluster, management level; the HPS source key is `HMPS`) | workforce_industry_clusters, people_current |
| Metrics counts | | `agg_dashboard_counts` | people_current, person_skills, learning_enrolments, job_postings |
| Interventions by level | FY27 movement and FY26 learning rows | `atp_hc_fact` (imported fact table), `agg_interventions_learning_by_level` | atp_hc_fact, learning_enrolments, people_current |
| Market raw-table inspector | Raw row browser, not a dashboard aggregate | not included; the export intentionally excludes row-level market records | job_postings, job_posting_skills, market_companies, market_sources, sector_classifications, market_trends |
| Skills readiness rows / peer rows | `dashboard_skills_readiness_rollup` | none needed | |
| Market posting total / sources (all sectors) | `dashboard_market_source_rollup` | `agg_market_source_by_sector` (`all` filter scope) | market_sources, job_postings |
| Market sector job trends | `dashboard_market_sector_job_trends` | none needed | |
| Workforce FTE by country, demographics mixes | `dashboard_country_count_rollup`, `dashboard_demographic_mix_rollup` | none needed | |
| Pyramid rows, industry clusters | `dashboard_role_family_comparison_rollup`, `dashboard_industry_cluster_rollup` | none needed | |
| M1 Executive: attrition and retention (PG01 Summary) | | `agg_m1_attrition_retention` (latest as-of date per country; key country, partner, level group; at most 1000 groups, else the query fails) | m1_attrition_retention_fact |
| M1 Executive: hiring by country (PG01 Summary) | | `agg_m1_hiring` (latest as-of date per country; key country, status, hire type; at most 1000 groups, else the query fails) | m1_oaob_hiring_fact, source_files |
| M1 Executive: competitive offers (PG01 Summary) | | `agg_m1_competitive_offer` (latest snapshot, labelled SG; key country, level group; at most 1000 groups, else the query fails) | m1_oaob_market_competitive_offer, source_files |
| M1 Executive: AI maturity and AI first (PG01b) | | `agg_m1_ai_reference` (one row per reference item; key country, dataset, row kind, row key; at most 1000 items in total across countries, else the query fails) | reference_datasets (active rows, sector all) |

### `agg_m1_ai_reference` row kinds (PG01b)

Each run stamps its rows with one `refreshed_at`. The page reads only the newest stamp, so an item a later run dropped is not shown.

| `row_kind` | From the payload | `row_key` | `group_key` | `label` | `code` | `text_value` | `number_value` | `flag_value` | `note` |
|---|---|---|---|---|---|---|---|---|---|
| `dimension` | `m1.ai-maturity-assessment`, `dimensions[]` | position, 4 digits | | `key` | `trend` | `confidence` | `currentLevel` | `priorityGap` | |
| `statement` | `m1.ai-first-questions`, `statements[]` | position | | `q` | `betty` | `dim` | `confidence` | `gap` | `sources` |
| `column` | `m1.ai-insights`, `columns[]` | position | `key` | `title` | | `listTitle` | | | |
| `metric` | `columns[].metrics[]` | column position, metric position | column `key` | `label` | | `value` | | | |
| `list_item` | `columns[].list[]` | column position, item position | column `key` | the item | | | | | |
| `bar` | `columns[].bars[]` | column position, bar position | column `key` | `label` | | `text` | `value` | | |
| `headline` | `working[]`, `fixing[]` | group, then position | `working` or `fixing` | `title` | | | | | |
| `dumbbell` | `dumbbellSteps[]` | position | | `name` | | `label` | `pct` | | `note` |
| `programme` | `literacyProgrammes[]`, `fluencyProgrammes[]` | group, then position | `literacy` or `fluency` | `label` | | | `value` | | |

`country_code`, `dataset_key`, `row_kind` and `row_key` form the key. `is_estimate` comes from the `reference_datasets` row.

## Count suppression (PG02 source tables)

Five tables hide every count under 5: `dashboard_country_count_rollup`, `dashboard_service_line_mix_rollup`, `agg_dashboard_metrics_by_sector`, `agg_landscape_composition` and `agg_job_family_structure`. The SQL returns a count only when it is 5 or more. Otherwise the count is null. A share follows its count and is null when the count is null. Denominators are raw. `agg_job_family_structure` is the exception: its totals and Other counts sum visible buckets, and a hidden bucket drops out of every link. See Known limits.

- The SQL returns null for any count under 5, zero included. The pages show a returned null count as `<5` and a null share as `Hidden`. A job-family category with no bucket at all is 0 and shows as `0`; a total or Other sum with no visible bucket shows as `Hidden`.
- The importer omits null cells, and an omitted cell keeps its stored value. So a rerun keeps a stored count or share whose new value is null. Clearing it needs COO sign-off. Job-family link counts are never null: a hidden link has no row.
- A keyed row whose source row has gone persists, because query entries are never pruned. Clearing a row that holds a raw count needs COO sign-off.
- `dashboard_service_line_mix_rollup` changed from replace mode to keyed. Its old row-hash rows persist beside the new rows, and the page may double-count them. Clearing them needs COO sign-off.

If this table already exists in AgenticOS Tables, it lacks the new partial column. Deleting it needs COO sign-off and is not part of this PR.

Known limits:

- Totals and Other counts in `agg_job_family_structure` sum visible buckets only. A category with no bucket at all is 0. A total or Other count is null when every bucket in its category is hidden. A slice that hides a bucket is `partial`, and the pages label its totals and Other counts `(partial)`. The top 12 groups, 30 families and 40 profiles are chosen by raw counts, so the labels folded into `Other` can depend on a hidden value.
- Composition order uses raw headcount, so the order can hint at a hidden value. Job-family link order uses each link's largest visible bucket.
- Rows with a hidden count still appear, with a null count. A hidden job-family link has no row.
- Live row counts and the NOT NULL status of the rollup tables are not verified.

## How the list was made
1. Import graph from each of the 28 `app/api/dashboard/**/route.ts` files, following `lib/betty/**`,
   collecting `betty_*.table` references in SQL and Drizzle table identifiers. Not followed: auth,
   sessions, invites, audit, AI usage, backups, Ask Betty, agents, chat, knowledge base, market-intelligence
   admin, planning, financials, data requests/intake, ingestion, exports. Reads that only came from
   `semantic-*.ts` (Ask Betty's semantic layer) are dropped.
2. Closure on a scratch Postgres 16 with betty-next's full migrations applied: FK targets, view/materialized-view
   bases, functions referenced by views/defaults/triggers, tables named in the rollup-refresh function bodies.

## Traced list (object, read by)
Routes reach these through `dashboard-data`/`dashboard-modules`; the file is the code that holds the query.

| Object | Read by (lib/betty/...) |
|---|---|
| `action_planning_scenarios` | repositories/governance.ts |
| `ai_insights` | dependency: base of approved_market_insights |
| `approved_market_insights` | repositories/governance.ts |
| `atp_hc_fact` | queries/atp.ts, queries/interventions-by-level.ts |
| `canonical_external_role_family_demand` | dependency: base of canonical_role_family_comparison |
| `canonical_internal_role_family_supply` | dependency: base of canonical_role_family_comparison |
| `canonical_role_family_comparison` | queries/role-family-pyramid-sql.ts |
| `capabilities` | account-vision-singapore.ts, country-report.ts, dashboard-builders.ts +3 |
| `capability_intervention_feasibility` | dependency: read by fn refresh_dashboard_skills_readiness_rollup |
| `client_cluster` | dependency: FK from overall_demands |
| `contingent_assignments` | queries/m2-contingent-capacity.ts |
| `country_scope_rules` | dependency: base of scoped_workforce_people |
| `course_capability_mappings` | dependency: read by fn refresh_dashboard_analytics_rollups_scoped_base |
| `courses` | dependency: FK from learning_enrolments |
| `dashboard_country_count_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_demographic_mix_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_headcount_derived_insight_rollup` | queries/headcount-derived-insights-sql.ts |
| `dashboard_industry_cluster_rollup` | dashboard-queries.ts, repositories/dashboard-rollups.ts |
| `dashboard_industry_heatmap_column_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_industry_heatmap_count_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_job_title_mapping_rollup` | repositories/job-title-mappings.ts |
| `dashboard_learning_capability_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_market_sector_job_trends` | repositories/dashboard-rollups.ts |
| `dashboard_market_source_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_person_capability_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_profiles` | repositories/dashboard-profiles.ts |
| `dashboard_role_family_comparison_rollup` | queries/role-family-pyramid-sql.ts |
| `dashboard_service_line_mix_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_skills_readiness_rollup` | dashboard-builders.ts, repositories/dashboard-rollups.ts |
| `dashboard_skills_readiness_snapshots` | dependency: base of readiness_rule_outcomes |
| `dashboard_worker_type_rollup` | repositories/dashboard-rollups.ts |
| `dashboard_workforce_scope_rollup` | repositories/dashboard-rollups.ts |
| `data_quality_checks` | dashboard-queries.ts |
| `data_quality_findings` | dashboard-queries.ts |
| `data_room_assets` | dependency: FK from source_files |
| `ddss_demand_acceptance_matrix` | queries/ddss-demand.ts |
| `demand_roles` | dashboard-modules.ts, ddss-demand.ts, queries/ddss-cluster-supply-gap.ts +1 |
| `external_posting_role_family_mappings` | dependency: base of canonical_external_role_family_demand |
| `fy27_business_line_strategy` | queries/fy27-business-line-strategy.ts |
| `headcount_workbook_diagnostics` | queries/workbook-snapshots.ts, workbook-diagnostics/headcount-diagnostics.ts |
| `human_reviews` | dependency: base of approved_market_insights |
| `industry_cluster_mappings` | dependency: base of workforce_industry_clusters |
| `insight_card_stream` | repositories/governance.ts |
| `insight_cards` | repositories/governance.ts |
| `insight_provenance_links` | repositories/governance.ts |
| `job_posting_skills` | dashboard-queries.ts, queries/client-market.ts, repositories/m4-market-intelligence.ts +1 |
| `job_postings` | dashboard-queries.ts, queries/client-market.ts, queries/m1-derived-sections.ts +4 |
| `learning_enrolments` | dashboard-queries.ts, queries/interventions-by-level.ts, queries/m2-source-payload-rollups.ts +1 |
| `learning_sessions` | dependency: FK from learning_enrolments |
| `m1_attrition_retention_fact` | queries/m1-oaob-attrition.ts, queries/m5-partner-attrition.ts |
| `m1_oaob_campus_yield` | queries/m1-oaob-attrition.ts |
| `m1_oaob_cost_per_hire` | queries/m1-oaob-attrition.ts |
| `m1_oaob_hiring_fact` | queries/m1-oaob-attrition.ts |
| `m1_oaob_market_competitive_offer` | queries/m1-oaob-attrition.ts |
| `m4_competitor_watch` | repositories/m4-market-intelligence.ts |
| `m4_country_metrics` | repositories/m4-market-intelligence.ts |
| `m4_glassdoor_reviews` | repositories/m4-market-intelligence.ts |
| `m4_market_ingestion_batches` | repositories/m4-market-intelligence.ts |
| `m4_ranked_signals` | repositories/m4-market-intelligence.ts |
| `m4_sentiment_signals` | repositories/m4-market-intelligence.ts |
| `m4_talent_flow` | repositories/m4-market-intelligence.ts |
| `m4_tension_scores` | repositories/m4-market-intelligence.ts |
| `m4_workforce_locations` | repositories/m4-market-intelligence.ts |
| `m4_workforce_trend` | repositories/m4-market-intelligence.ts |
| `market_companies` | dashboard-queries.ts, queries/client-market.ts, queries/m1-derived-sections.ts +3 |
| `market_sources` | dashboard-queries.ts, queries/client-market.ts, queries/m1-derived-sections.ts +3 |
| `market_trends` | country-report.ts, dashboard-queries.ts, route:market/raw-tables/route.ts |
| `mu_demands` | ddss-demand.ts, queries/ddss-demand.ts |
| `org_units` | dependency: FK from people |
| `overall_demands` | ddss-demand.ts, queries/ddss-demand.ts |
| `people_current` | dashboard-modules.ts, dashboard-queries.ts, queries/interventions-by-level.ts +3 |
| `people` | account-vision.ts, build-buy-borrow-rent.ts, dashboard-builders.ts +15 |
| `person_availability_signals` | dependency: read by fn refresh_dashboard_skills_readiness_rollup |
| `person_skills` | dashboard-queries.ts, queries/m2-source-payload-rollups.ts, repositories/dashboard-rollups.ts |
| `proactive_demands` | ddss-demand.ts, queries/ddss-demand.ts |
| `production_capabilities` | dependency: read by fn classify_capability_text |
| `production_capability_aliases` | dependency: read by fn classify_capability_text |
| `proficiency_validations` | dependency: read by fn refresh_dashboard_skills_readiness_rollup |
| `raw_workbook_rows` | dashboard-data-sources.ts, queries/ddss-demand-growth.ts, queries/headcount-derived-insights-sql.ts +4 |
| `readiness_capability_pillar` | repositories/dashboard-rollups.ts |
| `readiness_capability_rule_overrides` | repositories/dashboard-rollups.ts |
| `readiness_pillars` | repositories/dashboard-rollups.ts |
| `readiness_rule_outcomes` | repositories/dashboard-rollups.ts |
| `readiness_rule_settings` | repositories/dashboard-rollups.ts |
| `ref_fulfillment_channel` | dependency: FK from supply_pipeline |
| `ref_supply_status` | dependency: FK from supply_pipeline |
| `reference_datasets` | reference-datasets/index.ts, repositories/reference-datasets.ts |
| `role_capability_targets` | dependency: read by fn refresh_dashboard_skills_readiness_rollup |
| `role_family_aliases` | dependency: base of canonical_internal_role_family_supply |
| `role_family_mapping_snapshot` | queries/role-family-pyramid-sql.ts |
| `role_family_taxonomy` | dependency: base of canonical_internal_role_family_supply |
| `role_skill` | queries/ddss-demand.ts |
| `scoped_workforce_people` | dependency: base of workforce_industry_clusters |
| `sector_classifications` | dashboard-queries.ts, queries/m1-derived-sections.ts, repositories/dashboard-rollups.ts +2 |
| `skill_evidence_signals` | repositories/dashboard-rollups.ts |
| `skills` | account-vision-singapore.ts, account-vision.ts, brand-intelligence-agent.ts +23 |
| `source_files` | dashboard-data-sources.ts, dashboard-queries.ts, queries/atp.ts +6 |
| `supply_pipeline` | queries/ddss-cluster-supply-gap.ts, queries/ddss-demand.ts |
| `workforce_industry_clusters` | sector-query-scope.ts |
| `workforce_roster_coverage` | dependency: read by fn record_roster_country_coverage |
| `workforce_roster_selection` | dependency: base of people_current |
| `world_tomorrow_requirement_sets` | repositories/governance.ts |
| `world_tomorrow_skill_requirements` | repositories/governance.ts |

Rows marked `dependency:` only feed rollup refresh functions or are FK targets and are not imported.
