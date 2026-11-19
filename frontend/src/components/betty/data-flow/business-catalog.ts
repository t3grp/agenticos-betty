// Plain-English names for the business view of /data-flow. The edges are not
// written here: they come from lib/betty/data-flow-graph.json (which scripts
// write which tables, which tables reach which module). This file only names
// things. tests/architecture/data-flow-graph.test.ts fails when the graph
// gains a table or a writer script that this catalog doesn't name yet.

export type ArrivalRoute = "batch" | "upload" | "notion" | "built-in";

export const ARRIVAL_LABEL: Record<ArrivalRoute, string> = {
  batch: "batch",
  upload: "upload",
  notion: "notion",
  "built-in": "built-in",
};

export type SourceOrigin = "internal" | "external" | "betty";

export interface SourceFile {
  id: string;
  /** Whose data this is: the client's own, an outside market source, or Betty's own built-in content. */
  origin: SourceOrigin;
  nameKey: string;
  descriptionKey: string;
  formatKey: string;
  arrives: ArrivalRoute;
  /** Writer scripts (paths from data-flow-graph.json) that load this file. */
  writers: RegExp[];
  /** When a script loads several files at once, the topics this file covers. */
  topics?: TopicId[];
  /** Only claims writer scripts no other source claims. */
  fallback?: boolean;
}

export type TopicId =
  | "workforce"
  | "contractors"
  | "skills"
  | "learning"
  | "attrition"
  | "hiring"
  | "talent-plan"
  | "client-demand"
  | "labour-market"
  | "employer-reputation"
  | "job-market"
  | "role-families"
  | "strategy"
  | "reference"
  | "file-history";

export interface Topic {
  id: TopicId;
  nameKey: string;
  descriptionKey: string;
  /** Supports every page (traceability) rather than feeding one chart. */
  behindTheScenes?: boolean;
  tables: Record<string, string>;
}

export const TOPICS: Topic[] = [
  {
    id: "workforce",
    nameKey: "workforce.name",
    descriptionKey: "workforce.description",
    tables: {
      people: "workforce.tables.people",
      people_current: "workforce.tables.people_current",
      scoped_workforce_people: "workforce.tables.scoped_workforce_people",
      org_units: "workforce.tables.org_units",
      country_scope_rules: "workforce.tables.country_scope_rules",
      workforce_roster_coverage: "workforce.tables.workforce_roster_coverage",
      workforce_roster_families: "workforce.tables.workforce_roster_families",
      workforce_roster_selection: "workforce.tables.workforce_roster_selection",
      headcount_workbook_diagnostics: "workforce.tables.headcount_workbook_diagnostics",
      industry_cluster_mappings: "workforce.tables.industry_cluster_mappings",
      workforce_industry_clusters: "workforce.tables.workforce_industry_clusters",
      dashboard_industry_cluster_rollup: "workforce.tables.dashboard_industry_cluster_rollup",
      dashboard_headcount_derived_insight_rollup:
        "workforce.tables.dashboard_headcount_derived_insight_rollup",
    },
  },
  {
    id: "contractors",
    nameKey: "contractors.name",
    descriptionKey: "contractors.description",
    tables: { contingent_assignments: "contractors.tables.contingent_assignments" },
  },
  {
    id: "skills",
    nameKey: "skills.name",
    descriptionKey: "skills.description",
    tables: {
      skills: "skills.tables.skills",
      person_skills: "skills.tables.person_skills",
      skill_evidence_signals: "skills.tables.skill_evidence_signals",
      dashboard_person_capability_rollup: "skills.tables.dashboard_person_capability_rollup",
      dashboard_skills_readiness_rollup: "skills.tables.dashboard_skills_readiness_rollup",
      dashboard_skills_readiness_snapshots: "skills.tables.dashboard_skills_readiness_snapshots",
      classify_capability_text: "skills.tables.classify_capability_text",
      readiness_pillars: "skills.tables.readiness_pillars",
      readiness_capability_pillar: "skills.tables.readiness_capability_pillar",
      readiness_rule_settings: "skills.tables.readiness_rule_settings",
      readiness_capability_rule_overrides: "skills.tables.readiness_capability_rule_overrides",
      readiness_rule_outcomes: "skills.tables.readiness_rule_outcomes",
    },
  },
  {
    id: "learning",
    nameKey: "learning.name",
    descriptionKey: "learning.description",
    tables: { learning_enrolments: "learning.tables.learning_enrolments" },
  },
  {
    id: "attrition",
    nameKey: "attrition.name",
    descriptionKey: "attrition.description",
    tables: { m1_attrition_retention_fact: "attrition.tables.m1_attrition_retention_fact" },
  },
  {
    id: "hiring",
    nameKey: "hiring.name",
    descriptionKey: "hiring.description",
    tables: {
      m1_oaob_hiring_fact: "hiring.tables.m1_oaob_hiring_fact",
      m1_oaob_campus_yield: "hiring.tables.m1_oaob_campus_yield",
      m1_oaob_market_competitive_offer: "hiring.tables.m1_oaob_market_competitive_offer",
      m1_oaob_cost_per_hire: "hiring.tables.m1_oaob_cost_per_hire",
    },
  },
  {
    id: "talent-plan",
    nameKey: "talent-plan.name",
    descriptionKey: "talent-plan.description",
    tables: { atp_hc_fact: "talent-plan.tables.atp_hc_fact" },
  },
  {
    id: "client-demand",
    nameKey: "client-demand.name",
    descriptionKey: "client-demand.description",
    tables: {
      demand_roles: "client-demand.tables.demand_roles",
      overall_demands: "client-demand.tables.overall_demands",
      mu_demands: "client-demand.tables.mu_demands",
      proactive_demands: "client-demand.tables.proactive_demands",
      supply_pipeline: "client-demand.tables.supply_pipeline",
      role_skill: "client-demand.tables.role_skill",
      client_cluster: "client-demand.tables.client_cluster",
      ref_supply_status: "client-demand.tables.ref_supply_status",
      ref_fulfillment_channel: "client-demand.tables.ref_fulfillment_channel",
      ddss_demand_acceptance_matrix: "client-demand.tables.ddss_demand_acceptance_matrix",
    },
  },
  {
    id: "labour-market",
    nameKey: "labour-market.name",
    descriptionKey: "labour-market.description",
    tables: {
      m4_market_ingestion_batches: "labour-market.tables.m4_market_ingestion_batches",
      m4_country_metrics: "labour-market.tables.m4_country_metrics",
      m4_talent_flow: "labour-market.tables.m4_talent_flow",
      m4_ranked_signals: "labour-market.tables.m4_ranked_signals",
      m4_competitor_watch: "labour-market.tables.m4_competitor_watch",
      m4_tension_scores: "labour-market.tables.m4_tension_scores",
      m4_workforce_locations: "labour-market.tables.m4_workforce_locations",
      m4_workforce_trend: "labour-market.tables.m4_workforce_trend",
    },
  },
  {
    id: "employer-reputation",
    nameKey: "employer-reputation.name",
    descriptionKey: "employer-reputation.description",
    tables: {
      m4_glassdoor_reviews: "employer-reputation.tables.m4_glassdoor_reviews",
      m4_sentiment_signals: "employer-reputation.tables.m4_sentiment_signals",
    },
  },
  {
    id: "job-market",
    nameKey: "job-market.name",
    descriptionKey: "job-market.description",
    tables: {
      job_postings: "job-market.tables.job_postings",
      job_posting_skills: "job-market.tables.job_posting_skills",
      market_companies: "job-market.tables.market_companies",
      market_sources: "job-market.tables.market_sources",
      market_trends: "job-market.tables.market_trends",
      sector_classifications: "job-market.tables.sector_classifications",
    },
  },
  {
    id: "role-families",
    nameKey: "role-families.name",
    descriptionKey: "role-families.description",
    tables: {
      role_family_taxonomy: "role-families.tables.role_family_taxonomy",
      role_family_aliases: "role-families.tables.role_family_aliases",
      external_posting_role_family_mappings:
        "role-families.tables.external_posting_role_family_mappings",
      canonical_internal_role_family_supply:
        "role-families.tables.canonical_internal_role_family_supply",
      canonical_external_role_family_demand:
        "role-families.tables.canonical_external_role_family_demand",
      canonical_role_family_comparison: "role-families.tables.canonical_role_family_comparison",
      dashboard_role_family_comparison_rollup:
        "role-families.tables.dashboard_role_family_comparison_rollup",
      role_family_mapping_snapshot: "role-families.tables.role_family_mapping_snapshot",
    },
  },
  {
    id: "strategy",
    nameKey: "strategy.name",
    descriptionKey: "strategy.description",
    tables: {
      fy27_business_line_strategy: "strategy.tables.fy27_business_line_strategy",
      scenario_lever_targets: "strategy.tables.scenario_lever_targets",
    },
  },
  {
    id: "reference",
    nameKey: "reference.name",
    descriptionKey: "reference.description",
    tables: { reference_datasets: "reference.tables.reference_datasets" },
  },
  {
    id: "file-history",
    nameKey: "file-history.name",
    behindTheScenes: true,
    descriptionKey: "file-history.description",
    tables: {
      source_files: "file-history.tables.source_files",
      raw_workbook_rows: "file-history.tables.raw_workbook_rows",
      data_quality_checks: "file-history.tables.data_quality_checks",
      data_quality_findings: "file-history.tables.data_quality_findings",
    },
  },
];

const NORMALIZED_BUNDLE =
  /scripts\/ops\/(load-normalized-bundle|normalized-bundle-loader-core)\.mjs$/;
const SEPT_PUBLISHER = /scripts\/ops\/sea-september-workbook-publisher\.mjs$/;

export const SOURCE_FILES: SourceFile[] = [
  {
    id: "headcount",
    origin: "internal",
    nameKey: "headcount.name",
    descriptionKey: "headcount.description",
    formatKey: "headcount.format",
    arrives: "batch",
    writers: [
      NORMALIZED_BUNDLE,
      /load-sea-headcount-followup\.py$/,
      /workbook-diagnostics\/headcount-diagnostics\.ts$/,
      /lib\/betty\/dashboard-rollup-refresh\.ts$/,
    ],
    topics: ["workforce", "file-history"],
  },
  {
    id: "contractors",
    origin: "internal",
    nameKey: "contractors.name",
    descriptionKey: "contractors.description",
    formatKey: "contractors.format",
    arrives: "batch",
    writers: [NORMALIZED_BUNDLE, SEPT_PUBLISHER],
    topics: ["contractors"],
  },
  {
    id: "skills",
    origin: "internal",
    nameKey: "skills.name",
    descriptionKey: "skills.description",
    formatKey: "skills.format",
    arrives: "batch",
    writers: [NORMALIZED_BUNDLE],
    topics: ["skills"],
  },
  {
    id: "learning",
    origin: "internal",
    nameKey: "learning.name",
    descriptionKey: "learning.description",
    formatKey: "learning.format",
    arrives: "batch",
    writers: [NORMALIZED_BUNDLE],
    topics: ["learning"],
  },
  {
    id: "attrition",
    origin: "internal",
    nameKey: "attrition.name",
    descriptionKey: "attrition.description",
    formatKey: "attrition.format",
    arrives: "batch",
    writers: [
      /load-m1-oaob-attrition-data\.ts$/,
      /rebuild-m1-attrition-from-raw\.mjs$/,
      NORMALIZED_BUNDLE,
    ],
    topics: ["attrition", "file-history"],
  },
  {
    id: "recruiting",
    origin: "internal",
    nameKey: "recruiting.name",
    descriptionKey: "recruiting.description",
    formatKey: "recruiting.format",
    arrives: "batch",
    writers: [/load-m1-oaob-attrition-data\.ts$/, NORMALIZED_BUNDLE],
    topics: ["hiring", "file-history"],
  },
  {
    id: "atp",
    origin: "internal",
    nameKey: "atp.name",
    descriptionKey: "atp.description",
    formatKey: "atp.format",
    arrives: "batch",
    writers: [/ingestion\/atp-loader\.ts$/, /coolify-load-atp-facts\.mjs$/],
    topics: ["talent-plan", "file-history"],
  },
  {
    id: "ddss",
    origin: "internal",
    nameKey: "ddss.name",
    descriptionKey: "ddss.description",
    formatKey: "ddss.format",
    arrives: "batch",
    writers: [/load-ddss-demand-data\.ts$/, SEPT_PUBLISHER],
    topics: ["client-demand", "file-history"],
  },
  {
    id: "linkedin",
    origin: "external",
    nameKey: "linkedin.name",
    descriptionKey: "linkedin.description",
    formatKey: "linkedin.format",
    arrives: "batch",
    writers: [/load-m4-market-intelligence\.ts$/, /m4-linkedin-sections\.ts$/],
    topics: ["labour-market"],
  },
  {
    id: "michael-page",
    origin: "external",
    nameKey: "michael-page.name",
    descriptionKey: "michael-page.description",
    formatKey: "michael-page.format",
    arrives: "batch",
    writers: [/load-m4-market-intelligence\.ts$/, /051_michaelpage_sacrifice_factors\.sql$/],
    topics: ["employer-reputation"],
  },
  {
    id: "glassdoor",
    origin: "external",
    nameKey: "glassdoor.name",
    descriptionKey: "glassdoor.description",
    formatKey: "glassdoor.format",
    arrives: "batch",
    writers: [/load-m4-glassdoor-bundle\.mjs$/, /load-m4-glassdoor-apify-bundle\.mjs$/],
    topics: ["employer-reputation"],
  },
  {
    id: "strategy",
    origin: "internal",
    nameKey: "strategy.name",
    descriptionKey: "strategy.description",
    formatKey: "strategy.format",
    arrives: "batch",
    writers: [/load-fy27-strategy-on-a-page\.mjs$/],
  },
  {
    id: "settings-upload",
    origin: "internal",
    nameKey: "settings-upload.name",
    descriptionKey: "settings-upload.description",
    formatKey: "settings-upload.format",
    arrives: "upload",
    writers: [/data-intake\/contracts\//],
  },
  {
    id: "ask-betty-upload",
    origin: "internal",
    nameKey: "ask-betty-upload.name",
    descriptionKey: "ask-betty-upload.description",
    formatKey: "ask-betty-upload.format",
    arrives: "upload",
    writers: [/intake\/writer\.ts$/],
  },
  {
    id: "ask-betty-saved-table",
    origin: "internal",
    nameKey: "ask-betty-saved-table.name",
    descriptionKey: "ask-betty-saved-table.description",
    formatKey: "ask-betty-saved-table.format",
    arrives: "upload",
    writers: [/repositories\/user-datasets\.ts$/],
  },
  {
    id: "reference",
    origin: "betty",
    nameKey: "reference.name",
    descriptionKey: "reference.description",
    formatKey: "reference.format",
    arrives: "built-in",
    writers: [
      /build-reference-datasets-seed\.ts$/,
      /071_reference_datasets\.sql$/,
      /build-findings-evidence-migration\.ts$/,
      /093_m1_strategic_findings_v2\.sql$/,
      /set-executive-headlines\.ts$/,
    ],
  },
  {
    id: "job-ads",
    origin: "external",
    nameKey: "job-ads.name",
    descriptionKey: "job-ads.description",
    formatKey: "job-ads.format",
    arrives: "built-in",
    writers: [/003_market_intelligence_seed_model\.sql$/],
  },
  {
    id: "job-families",
    origin: "betty",
    nameKey: "job-families.name",
    descriptionKey: "job-families.description",
    formatKey: "job-families.format",
    arrives: "built-in",
    writers: [
      /infer-canonical-role-family-mappings\.ts$/,
      /015_canonical_role_family_taxonomy\.sql$/,
      /064_role_family_mapping_snapshot\.sql$/,
    ],
  },
  {
    id: "set-up",
    origin: "betty",
    nameKey: "set-up.name",
    descriptionKey: "set-up.description",
    formatKey: "set-up.format",
    arrives: "built-in",
    writers: [/db\/migrations\/.+\.sql$/],
    fallback: true,
  },
];

export const TOPIC_BY_TABLE: Map<string, TopicId> = new Map(
  TOPICS.flatMap((topic) => Object.keys(topic.tables).map((table) => [table, topic.id] as const)),
);
