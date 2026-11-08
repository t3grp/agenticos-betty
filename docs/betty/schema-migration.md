# Betty dashboard schema (Alembic 0296)

`backend/alembic/versions/0296_betty_workforce_schema.py` creates the `betty_workforce` objects that
betty-next's `app/api/dashboard/*` routes read, with the same names, so its SQL ports unchanged.
Scope (Sherman, 8 Nov): only what the dashboard reads, not all ~128 betty-next tables.

## How the list was made
1. Import graph from each of the 28 `app/api/dashboard/**/route.ts` files, following `lib/betty/**`,
   collecting `betty_*.table` references in SQL and Drizzle table identifiers. Not followed: auth,
   sessions, invites, audit, AI usage, backups, Ask Betty, agents, chat, knowledge base, market-intelligence
   admin, planning, financials, data requests/intake, ingestion, exports. Reads that only came from
   `semantic-*.ts` (Ask Betty's semantic layer) are dropped.
2. Closure on a scratch Postgres 16 with betty-next's full migrations applied: FK targets, view/materialized-view
   bases, functions referenced by views/defaults/triggers, tables named in the rollup-refresh function bodies.
3. Everything else dropped, then `pg_dump -s`. Result: `app/betty/schema/sql/dashboard_schema.sql`
   (103 objects: 92 tables + 11 views, 17 functions, schema `betty_workforce` only).
   No `vector` extension needed.

Repeatable via `harness` scripts kept outside the repo; rerun when betty-next adds a dashboard table.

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

## Not copied (betty-next tables the dashboard never reads)
All of `betty_ingestion`, `betty_legacy`, `betty_kg`, `betty_governance`, `betty_external`, `bee_raw`; in
`betty_workforce`: auth_*, rate_limit_window, chat_*, ask_betty_*, agent_run*, betty_room*, saved_artifact*,
rbac_* audit, audit_event_search, planning_*, mi_*, fin_*, kb_*, data_intake_*/data_request*, backups, state_version.
Held until entitlements are mapped: rbac_scope_grants.

## Proof (devbox, Postgres 16)
- `alembic upgrade head`: 92 tables, 17 functions; every object on the list exists (missing = []), nothing extra.
- `downgrade base`: 0 Betty tables; only `public.alembic_version` differs from the pre-snapshot.
- Re-upgrade: identical object list. `refresh_dashboard_rollups()` runs on the empty schema.
- Not checked: the full BettyOS Alembic chain on its CI, any data, row counts versus betty-next.

## Updating
Regenerate the dump as above and replace `sql/dashboard_schema.sql`. Future changes ship as a new Alembic revision
(ALTER), never an edit to 0296 once deployed.
