import type { TopicId } from "@/components/betty/data-flow/business-catalog";

/**
 * Server only. Which writer scripts load each source file, and which database tables belong to
 * each topic. Both name files and tables of the codebase, so neither may reach the browser unless
 * `BETTY_DATA_FLOW_TECHNICAL` is on; the business-catalog the client imports holds only names.
 * A test fails if a client module imports this file.
 */
const NORMALIZED_BUNDLE =
  /scripts\/ops\/(load-normalized-bundle|normalized-bundle-loader-core)\.mjs$/;
const SEPT_PUBLISHER = /scripts\/ops\/sea-september-workbook-publisher\.mjs$/;
const SHARED_2 = /load-m1-oaob-attrition-data\.ts$/;
const SHARED_3 = /load-m4-market-intelligence\.ts$/;

export const SOURCE_WRITERS: Record<string, RegExp[]> = {
  headcount: [
    NORMALIZED_BUNDLE,
    /load-sea-headcount-followup\.py$/,
    /workbook-diagnostics\/headcount-diagnostics\.ts$/,
    /lib\/betty\/dashboard-rollup-refresh\.ts$/,
  ],
  contractors: [NORMALIZED_BUNDLE, SEPT_PUBLISHER],
  skills: [NORMALIZED_BUNDLE],
  learning: [NORMALIZED_BUNDLE],
  attrition: [SHARED_2, /rebuild-m1-attrition-from-raw\.mjs$/, NORMALIZED_BUNDLE],
  recruiting: [SHARED_2, NORMALIZED_BUNDLE],
  atp: [/ingestion\/atp-loader\.ts$/, /coolify-load-atp-facts\.mjs$/],
  ddss: [/load-ddss-demand-data\.ts$/, SEPT_PUBLISHER],
  linkedin: [SHARED_3, /m4-linkedin-sections\.ts$/],
  "michael-page": [SHARED_3, /051_michaelpage_sacrifice_factors\.sql$/],
  glassdoor: [/load-m4-glassdoor-bundle\.mjs$/, /load-m4-glassdoor-apify-bundle\.mjs$/],
  strategy: [/load-fy27-strategy-on-a-page\.mjs$/],
  "settings-upload": [/data-intake\/contracts\//],
  "ask-betty-upload": [/intake\/writer\.ts$/],
  "ask-betty-saved-table": [/repositories\/user-datasets\.ts$/],
  reference: [
    /build-reference-datasets-seed\.ts$/,
    /071_reference_datasets\.sql$/,
    /build-findings-evidence-migration\.ts$/,
    /093_m1_strategic_findings_v2\.sql$/,
    /set-executive-headlines\.ts$/,
  ],
  "job-ads": [/003_market_intelligence_seed_model\.sql$/],
  "job-families": [
    /infer-canonical-role-family-mappings\.ts$/,
    /015_canonical_role_family_taxonomy\.sql$/,
    /064_role_family_mapping_snapshot\.sql$/,
  ],
  "set-up": [/db\/migrations\/.+\.sql$/],
};

export const TOPIC_TABLES: Record<TopicId, string[]> = {
  workforce: [
    "people",
    "people_current",
    "scoped_workforce_people",
    "org_units",
    "country_scope_rules",
    "workforce_roster_coverage",
    "workforce_roster_families",
    "workforce_roster_selection",
    "headcount_workbook_diagnostics",
    "industry_cluster_mappings",
    "workforce_industry_clusters",
    "dashboard_industry_cluster_rollup",
    "dashboard_headcount_derived_insight_rollup",
  ],
  contractors: ["contingent_assignments"],
  skills: [
    "skills",
    "person_skills",
    "skill_evidence_signals",
    "dashboard_person_capability_rollup",
    "dashboard_skills_readiness_rollup",
    "dashboard_skills_readiness_snapshots",
    "classify_capability_text",
    "readiness_pillars",
    "readiness_capability_pillar",
    "readiness_rule_settings",
    "readiness_capability_rule_overrides",
    "readiness_rule_outcomes",
  ],
  learning: ["learning_enrolments"],
  attrition: ["m1_attrition_retention_fact"],
  hiring: [
    "m1_oaob_hiring_fact",
    "m1_oaob_campus_yield",
    "m1_oaob_market_competitive_offer",
    "m1_oaob_cost_per_hire",
  ],
  "talent-plan": ["atp_hc_fact"],
  "client-demand": [
    "demand_roles",
    "overall_demands",
    "mu_demands",
    "proactive_demands",
    "supply_pipeline",
    "role_skill",
    "client_cluster",
    "ref_supply_status",
    "ref_fulfillment_channel",
    "ddss_demand_acceptance_matrix",
  ],
  "labour-market": [
    "m4_market_ingestion_batches",
    "m4_country_metrics",
    "m4_talent_flow",
    "m4_ranked_signals",
    "m4_competitor_watch",
    "m4_tension_scores",
    "m4_workforce_locations",
    "m4_workforce_trend",
  ],
  "employer-reputation": ["m4_glassdoor_reviews", "m4_sentiment_signals"],
  "job-market": [
    "job_postings",
    "job_posting_skills",
    "market_companies",
    "market_sources",
    "market_trends",
    "sector_classifications",
  ],
  "role-families": [
    "role_family_taxonomy",
    "role_family_aliases",
    "external_posting_role_family_mappings",
    "canonical_internal_role_family_supply",
    "canonical_external_role_family_demand",
    "canonical_role_family_comparison",
    "dashboard_role_family_comparison_rollup",
    "role_family_mapping_snapshot",
  ],
  strategy: ["fy27_business_line_strategy", "scenario_lever_targets"],
  reference: ["reference_datasets"],
  "file-history": [
    "source_files",
    "raw_workbook_rows",
    "data_quality_checks",
    "data_quality_findings",
  ],
};

export const TOPIC_BY_TABLE: Map<string, TopicId> = new Map(
  (Object.entries(TOPIC_TABLES) as Array<[TopicId, string[]]>).flatMap(([topic, tables]) =>
    tables.map((table) => [table, topic] as const),
  ),
);
