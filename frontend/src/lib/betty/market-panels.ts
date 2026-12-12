import type { MarketModule } from "./market";
export type MarketMetric = {
  percentScale?: "rate" | "ratio";
  countField?: string;
  field: string;
  unit: "count" | "percent" | "score" | "number" | "days" | "signed" | "text";
};
export type MarketPanel = {
  minimumCount?: number;
  id: string;
  slice: string;
  labels: string[];
  metrics: MarketMetric[];
  tabs: string[];
  filter?: { field: string; value: string };
};
export const MARKET_TABS = [
  "overview",
  "reviews",
  "market",
  "postings",
  "quality",
  "data-gallery",
] as const;
/** Pipeline is the same M4 module with a postings-first tab order. */
export const PIPELINE_TABS = [
  "postings",
  "overview",
  "market",
  "reviews",
  "quality",
  "data-gallery",
] as const;
/** Clients shows aggregate sector coverage only, on one tab. */
export const CLIENT_TABS = ["overview"] as const;
export const DDSS_TABS = [
  "overview",
  "demand",
  "urgent",
  "tension",
  "competitor",
  "action",
] as const;
const DDSS_EVIDENCE_TABS = ["overview", "demand", "urgent", "tension", "competitor", "action"];
export const MARKET_PANELS: MarketPanel[] = [
  {
    id: "snapshot",
    slice: "countryMetrics",
    labels: ["country_code"],
    metrics: [
      {
        field: "employee_count",
        unit: "count",
      },
      {
        field: "open_job_count",
        unit: "count",
      },
      {
        field: "hire_count",
        unit: "count",
      },
      {
        field: "attrition_rate",
        unit: "percent",
        percentScale: "rate",
      },
      {
        field: "one_year_growth_rate",
        unit: "percent",
        percentScale: "rate",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "workforce",
    slice: "workforceTrend",
    labels: ["country_code"],
    metrics: [
      {
        field: "employee_count",
        unit: "count",
      },
      {
        field: "hire_count",
        unit: "count",
      },
      {
        field: "departure_count",
        unit: "count",
      },
      {
        field: "one_year_growth_rate",
        unit: "percent",
        percentScale: "ratio",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "locations",
    slice: "workforceLocations",
    labels: ["location_name"],
    metrics: [
      {
        field: "employee_count",
        unit: "count",
      },
      {
        field: "employee_share",
        unit: "percent",
        percentScale: "ratio",
      },
      {
        field: "one_year_hire_count",
        unit: "count",
      },
      {
        field: "attrition_rate",
        unit: "percent",
        percentScale: "ratio",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "flow",
    slice: "talentFlow",
    labels: ["company_name", "flow_direction"],
    metrics: [
      {
        field: "flow_count",
        unit: "count",
      },
      {
        field: "net_change",
        unit: "signed",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "sentiment",
    slice: "sentiment",
    labels: ["sentiment_topic", "metric_label"],
    metrics: [
      {
        field: "metric_value",
        unit: "percent",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "competitors",
    slice: "competitorWatch",
    labels: ["competitor_name"],
    metrics: [
      {
        field: "demand_overlap_count",
        unit: "count",
      },
      {
        field: "talent_flow_share",
        unit: "percent",
        percentScale: "rate",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "reviews",
    minimumCount: 10,
    slice: "glassdoorSegments",
    labels: ["segment"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "overall_avg",
        countField: "overall_count",
        unit: "score",
      },
    ],
    tabs: ["overview", "reviews", "market"],
    filter: { field: "segment", value: "all" },
  },
  {
    id: "subscores",
    minimumCount: 10,
    slice: "glassdoorBenchmark",
    labels: ["country_code"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "overall_avg",
        countField: "overall_count",
        unit: "score",
      },
      {
        field: "work_life_balance_avg",
        countField: "work_life_balance_count",
        unit: "score",
      },
      {
        field: "culture_and_values_avg",
        countField: "culture_and_values_count",
        unit: "score",
      },
      {
        field: "career_opportunities_avg",
        countField: "career_opportunities_count",
        unit: "score",
      },
      {
        field: "compensation_and_benefits_avg",
        countField: "compensation_and_benefits_count",
        unit: "score",
      },
      {
        field: "senior_leadership_avg",
        countField: "senior_leadership_count",
        unit: "score",
      },
    ],
    tabs: ["reviews"],
  },
  {
    id: "reviewTrend",
    minimumCount: 10,
    slice: "glassdoorComparisonQuarters",
    labels: ["country_code", "quarter"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "average_overall_rating",
        countField: "review_count",
        unit: "score",
      },
    ],
    tabs: ["reviews"],
  },
  {
    id: "tension",
    slice: "tensionScores",
    labels: ["sector_tag", "skill_category"],
    metrics: [
      {
        field: "recruiting_urgency_score",
        unit: "number",
      },
      {
        field: "poaching_intensity_score",
        unit: "number",
      },
      {
        field: "tension_score",
        unit: "number",
      },
    ],
    tabs: ["overview", "market"],
  },
  {
    id: "skill",
    slice: "rankedSignals",
    labels: ["label"],
    metrics: [
      {
        field: "value_count",
        unit: "count",
      },
    ],
    tabs: ["market"],
    filter: {
      field: "signal_type",
      value: "skill",
    },
  },
  {
    id: "school",
    slice: "rankedSignals",
    labels: ["label"],
    metrics: [
      {
        field: "value_count",
        unit: "count",
      },
    ],
    tabs: ["market"],
    filter: {
      field: "signal_type",
      value: "school",
    },
  },
  {
    id: "title",
    slice: "rankedSignals",
    labels: ["label"],
    metrics: [
      {
        field: "value_count",
        unit: "count",
      },
    ],
    tabs: ["market"],
    filter: {
      field: "signal_type",
      value: "title",
    },
  },
  {
    id: "postingKpis",
    slice: "postingKpis",
    labels: ["country_code"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
      {
        field: "company_count",
        unit: "count",
      },
      {
        field: "source_count",
        unit: "count",
      },
      {
        field: "skill_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "families",
    slice: "roleFamilyDemand",
    labels: ["role_family"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "clusters",
    slice: "skillClusterDemand",
    labels: ["skill_cluster"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "arrangement",
    slice: "workArrangementSplit",
    labels: ["work_arrangement"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "employment",
    slice: "employmentTypeSplit",
    labels: ["employment_type"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "priorities",
    slice: "postingPriorityFlags",
    labels: ["skill_priority"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "status",
    slice: "jobStatusSplit",
    labels: ["job_status"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "source",
    slice: "sourceCoverageByType",
    labels: ["source_type"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "companies",
    slice: "topHiringCompanies",
    labels: ["company_name"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "companySector",
    slice: "companySectorSplit",
    labels: ["company_sector_tag"],
    metrics: [
      {
        field: "company_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "companyCountry",
    slice: "companyCountrySplit",
    labels: ["company_country"],
    metrics: [
      {
        field: "company_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "flags",
    slice: "skillSignalFlags",
    labels: ["country_code"],
    metrics: [
      {
        field: "ai_related_postings",
        unit: "count",
      },
      {
        field: "data_related_postings",
        unit: "count",
      },
      {
        field: "cloud_related_postings",
        unit: "count",
      },
      {
        field: "security_related_postings",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "sectorReview",
    slice: "sectorReviewSignals",
    labels: ["priority_sector"],
    metrics: [
      {
        field: "review_required_count",
        unit: "count",
      },
      {
        field: "auto_confirmed_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "salary",
    slice: "salaryBands",
    labels: ["role_family", "salary_currency"],
    metrics: [
      {
        field: "pay_posting_count",
        unit: "count",
      },
      {
        field: "pay_p25",
        unit: "number",
      },
      {
        field: "pay_median",
        unit: "number",
      },
      {
        field: "pay_p75",
        unit: "number",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "salaryCoverage",
    slice: "salaryCoverage",
    labels: ["country_code"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
      {
        field: "pay_posting_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "roleTrend",
    slice: "roleTrends",
    labels: ["role", "sector"],
    metrics: [
      {
        field: "current_count",
        unit: "count",
      },
      {
        field: "prior_count",
        unit: "count",
      },
    ],
    tabs: ["postings"],
  },
  {
    id: "leadership",
    minimumCount: 10,
    slice: "glassdoorSegments",
    labels: ["segment"],
    metrics: [
      {
        field: "senior_leadership_avg",
        countField: "senior_leadership_count",
        unit: "score",
      },
    ],
    tabs: ["quality"],
    filter: { field: "segment", value: "all" },
  },
  {
    id: "qualitySentiment",
    slice: "talentSentiment",
    labels: ["metric_label"],
    metrics: [
      { field: "metric_value", unit: "percent", percentScale: "rate" },
      { field: "overall_avg", unit: "score", countField: "overall_count" },
      { field: "review_count", unit: "count" },
    ],
    tabs: ["quality"],
  },
  {
    id: "coverage",
    slice: "notionSentimentSourceCoverage",
    labels: ["platform"],
    metrics: [
      {
        field: "records",
        unit: "count",
      },
    ],
    tabs: ["quality"],
  },
  {
    id: "tenure",
    minimumCount: 20,
    slice: "glassdoorTenure",
    labels: ["segment"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "overall_avg",
        countField: "overall_count",
        unit: "score",
      },
    ],
    tabs: ["reviews"],
  },
  {
    id: "benchmark",
    minimumCount: 10,
    slice: "glassdoorBenchmark",
    labels: ["country_code"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "overall_avg",
        countField: "overall_count",
        unit: "score",
      },
    ],
    tabs: ["overview", "reviews"],
  },
  {
    id: "employeeViews",
    slice: "glassdoorEmployeeViews",
    labels: ["job_title"],
    metrics: [
      {
        field: "review_count",
        unit: "count",
      },
      {
        field: "average_overall_rating",
        unit: "score",
      },
    ],
    tabs: ["reviews", "market"],
  },
  {
    id: "signalConfidence",
    slice: "signalConfidence",
    labels: [],
    metrics: [
      {
        field: "confidence_score",
        unit: "percent",
      },
      {
        field: "posting_count",
        unit: "count",
      },
    ],
    tabs: ["quality"],
  },
  {
    id: "digest",
    slice: "intelligenceDigest",
    labels: ["role_family", "priority_sector"],
    metrics: [
      {
        field: "posting_count",
        unit: "count",
      },
      {
        field: "market_momentum_score",
        unit: "percent",
      },
      {
        field: "confidence_score",
        unit: "percent",
      },
      { field: "suggested_action", unit: "text" },
    ],
    tabs: ["quality"],
  },
  {
    id: "takeaways",
    slice: "sentimentSummaries",
    labels: ["metric_key"],
    metrics: [
      {
        field: "score",
        unit: "score",
        countField: "rating_count",
      },
      {
        field: "rating_count",
        unit: "count",
      },
    ],
    tabs: ["quality"],
  },
];
export const DDSS_PANELS: MarketPanel[] = [
  {
    id: "totals",
    slice: "totals",
    labels: ["country_code"],
    metrics: [
      {
        field: "demand_roles",
        unit: "count",
      },
      {
        field: "overdue_roles",
        unit: "count",
      },
      {
        field: "critical_roles",
        unit: "count",
      },
      {
        field: "high_roles",
        unit: "count",
      },
      {
        field: "mean_aging_days",
        unit: "days",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "statuses",
    slice: "gapFunnel",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "channels",
    slice: "channelCounts",
    labels: ["fulfillment_channel"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview", "action"],
  },
  {
    id: "pipeline",
    slice: "clusterGap",
    labels: ["skill_cluster"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "with_pipeline",
        unit: "count",
      },
      {
        field: "coverage_percent",
        unit: "percent",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "country",
    slice: "countryCounts",
    labels: ["country_code"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "priority",
    slice: "priorityCounts",
    labels: ["priority"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "clusters",
    slice: "skillHeatmap",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "gap_roles",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "pressure",
    slice: "sectorPulse",
    labels: ["cluster"],
    metrics: [
      {
        field: "open_roles",
        unit: "count",
      },
      {
        field: "gap_percent",
        unit: "percent",
      },
      {
        field: "priority_account_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "aging",
    slice: "agingPressure",
    labels: ["aging_band"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "quality",
    slice: "dataQuality",
    labels: ["label"],
    metrics: [{ field: "value", unit: "count" }],
    tabs: DDSS_EVIDENCE_TABS,
  },
  {
    id: "projections",
    slice: "projection",
    labels: ["label"],
    metrics: [
      {
        field: "value",
        unit: "number",
      },
    ],
    tabs: DDSS_EVIDENCE_TABS,
  },
  {
    id: "diagnostics",
    slice: "diagnostics",
    labels: ["label"],
    metrics: [
      {
        field: "value",
        unit: "number",
      },
    ],
    tabs: DDSS_EVIDENCE_TABS,
  },
  {
    id: "actions",
    slice: "actionSignals",
    labels: ["label"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["action"],
  },
  {
    id: "recruitingStatus",
    slice: "recruitingStatus",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "recruitingSkills",
    slice: "recruitingSkills",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "recruitingPriority",
    slice: "recruitingPriority",
    labels: ["priority"],
    metrics: [{ field: "role_count", unit: "count" }],
    tabs: ["demand"],
  },
  {
    id: "recruitingClients",
    slice: "recruitingClients",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["demand"],
  },
  {
    id: "urgentStatus",
    slice: "urgentStatus",
    labels: ["role_status"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentPriority",
    slice: "urgentPriority",
    labels: ["priority"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentSkills",
    slice: "urgentSkills",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "urgentClients",
    slice: "urgentClients",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["urgent"],
  },
  {
    id: "hotspots",
    slice: "clientHotspots",
    labels: ["deal_client_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
      {
        field: "gap_roles",
        unit: "count",
      },
      {
        field: "aging_roles",
        unit: "count",
      },
    ],
    tabs: ["overview"],
  },
  {
    id: "competitors",
    slice: "competitorWatch",
    labels: ["competitor_name"],
    metrics: [
      {
        field: "demand_overlap_count",
        unit: "count",
      },
      { field: "talent_flow_share", unit: "percent", percentScale: "rate" },
    ],
    tabs: ["competitor"],
  },
  {
    id: "ddssPressure",
    slice: "skillDemand",
    labels: ["skill_category_group"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["tension"],
  },
  {
    id: "actionChannels",
    slice: "channelCounts",
    labels: ["fulfillment_channel"],
    metrics: [
      {
        field: "role_count",
        unit: "count",
      },
    ],
    tabs: ["action"],
  },
];
export const CLIENT_PANELS: MarketPanel[] = [
  { ...MARKET_PANELS.find((panel) => panel.id === "postingKpis")!, tabs: ["overview"] },
  {
    id: "clientSectorCoverage",
    slice: "companySectorSplit",
    labels: ["company_sector_tag"],
    metrics: [{ field: "company_count", unit: "count" }],
    tabs: ["overview"],
  },
  {
    id: "clientSectorDemand",
    slice: "sectorPulse",
    labels: ["priority_sector", "role_family"],
    metrics: [
      { field: "posting_count", unit: "count" },
      { field: "market_momentum_score", unit: "percent" },
    ],
    tabs: ["overview"],
  },
];
export function marketPanels(moduleId: MarketModule): MarketPanel[] {
  if (moduleId === "clients") return CLIENT_PANELS;
  return moduleId === "ddss-sea" ? DDSS_PANELS : MARKET_PANELS;
}
