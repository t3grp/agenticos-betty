/** Invented aggregate evidence shared by tests and source/native acceptance captures. */
import type { BettyRow } from "./tables-source";
import type { MarketModule } from "./market";
// i18n-exempt: invented source-shaped data for tests and acceptance captures.
export const MARKET_SOURCE_FIXTURES: Record<string, Record<string, unknown>[]> = {
  glassdoorGlobalBenchmark: [
    {
      country_code: "AU",
      review_count: 100,
      current_review_count: 60,
      former_review_count: 40,
      overall_avg: 4.0,
      min_reviews: 30,
    },
    {
      country_code: "GB",
      review_count: 100,
      current_review_count: 60,
      former_review_count: 40,
      overall_avg: 4.0,
      min_reviews: 30,
    },
  ],
  sourceConfidence: [
    {
      source_name: "Synthetic job board",
      source_type: "job_board",
      posting_count: 240,
      source_confidence: 0.8,
    },
    {
      source_name: "Synthetic company page",
      source_type: "company_page",
      posting_count: 120,
      source_confidence: 0.6,
    },
  ],
  sectorPulse: [
    {
      priority_sector: "Technology",
      role_family: "Synthetic engineer",
      posting_count: 240,
      market_momentum_score: 66.7,
    },
    {
      priority_sector: "Products",
      role_family: "Synthetic consultant",
      posting_count: 120,
      market_momentum_score: 33.3,
    },
  ],
  glassdoorEmployeeViews: [
    { job_title: "Synthetic engineer", review_count: 80, average_overall_rating: 3.7 },
    { job_title: "Synthetic consultant", review_count: 40, average_overall_rating: 3.1 },
  ],
  countryMetrics: [
    {
      country_code: "SG",
      employee_count: 1240,
      open_job_count: 180,
      hire_count: 120,
      departure_count: 90,
      attrition_rate: 0.073,
      one_year_growth_rate: 0.125,
    },
  ],
  workforceTrend: [
    {
      country_code: "SG",
      employee_count: 1240,
      hire_count: 120,
      departure_count: 90,
      one_year_growth_rate: 0.125,
    },
  ],
  workforceLocations: [
    {
      location_name: "Synthetic central",
      employee_count: 850,
      employee_share: 0.685,
      one_year_hire_count: 80,
      attrition_rate: 0.073,
    },
    {
      location_name: "Synthetic east",
      employee_count: 390,
      employee_share: 0.315,
      one_year_hire_count: 40,
      attrition_rate: 0.062,
    },
  ],
  talentFlow: [
    {
      company_name: "Synthetic North",
      flow_direction: "inbound",
      flow_count: 80,
      net_change: 60,
    },
    {
      company_name: "Synthetic South",
      flow_direction: "outbound",
      flow_count: 40,
      net_change: -25,
    },
  ],
  rankedSignals: [
    {
      signal_type: "skill",
      label: "Synthetic cloud",
      value_count: 120,
    },
    {
      signal_type: "skill",
      label: "Synthetic data",
      value_count: 90,
    },
    {
      signal_type: "school",
      label: "Synthetic university",
      value_count: 85,
    },
    {
      signal_type: "title",
      label: "Synthetic engineer",
      value_count: 75,
    },
  ],
  sentiment: [
    {
      sentiment_topic: "Retention",
      metric_label: "Considering move",
      metric_value: 42.5,
    },
    {
      sentiment_topic: "Retention",
      metric_label: "Staying",
      metric_value: 57.5,
    },
  ],
  competitorWatch: [
    {
      competitor_name: "Synthetic North",
      demand_overlap_count: 60,
      talent_flow_share: 35.5,
    },
  ],
  tensionScores: [
    {
      sector_tag: "Technology",
      skill_category: "Synthetic cloud",
      recruiting_urgency_score: 75,
      poaching_intensity_score: 65,
      tension_score: 70,
    },
  ],
  glassdoorReviews: [
    {
      segment: "all",
      review_count: 120,
      average_overall_rating: 3.5,
      average_senior_leadership: 3.2,
    },
  ],
  glassdoorSegments: [
    {
      segment: "all",
      review_count: 120,
      overall_count: 120,
      work_life_balance_count: 120,
      culture_and_values_count: 120,
      diversity_and_inclusion_count: 120,
      career_opportunities_count: 120,
      compensation_and_benefits_count: 120,
      senior_leadership_count: 120,

      overall_avg: 3.5,
      work_life_balance_avg: 3.4,
      culture_and_values_avg: 3.6,
      career_opportunities_avg: 3.7,
      compensation_and_benefits_avg: 3.3,
      senior_leadership_avg: 3.2,
    },
    {
      segment: "current",
      review_count: 80,
      overall_count: 80,
      work_life_balance_count: 80,
      culture_and_values_count: 80,
      diversity_and_inclusion_count: 80,
      career_opportunities_count: 80,
      compensation_and_benefits_count: 80,
      senior_leadership_count: 80,

      overall_avg: 3.7,
    },
    {
      segment: "former",
      review_count: 40,
      overall_count: 40,
      work_life_balance_count: 40,
      culture_and_values_count: 40,
      diversity_and_inclusion_count: 40,
      career_opportunities_count: 40,
      compensation_and_benefits_count: 40,
      senior_leadership_count: 40,

      overall_avg: 3.1,
    },
  ],
  glassdoorQuarters: [
    {
      quarter: "2026-Q2",
      review_count: 50,
      average_overall_rating: 3.4,
    },
    {
      quarter: "2026-Q3",
      review_count: 70,
      average_overall_rating: 3.6,
    },
  ],
  postingKpis: [
    {
      country_code: "SG",
      posting_count: 360,
      company_count: 25,
      source_count: 8,
      skill_count: 40,
    },
  ],
  skillSignalFlags: [
    {
      country_code: "SG",
      ai_related_postings: 120,
      data_related_postings: 180,
      cloud_related_postings: 150,
      security_related_postings: 90,
    },
  ],
  sectorReviewSignals: [
    {
      priority_sector: "Technology",
      review_required_count: 20,
      auto_confirmed_count: 80,
    },
  ],
  salaryBands: [
    {
      role_family: "Synthetic engineer",
      salary_currency: "SGD",
      pay_posting_count: 80,
      pay_p25: 5000,
      pay_median: 6500,
      pay_p75: 8000,
    },
  ],
  salaryCoverage: [
    {
      country_code: "SG",
      posting_count: 360,
      pay_posting_count: 160,
    },
  ],
  roleTrends: [
    {
      role: "Synthetic engineer",
      sector: "Technology",
      current_count: 80,
      prior_count: 60,
    },
  ],
  roleFamilyDemand: [
    {
      role_family: "Synthetic primary",
      posting_count: 240,
    },
    {
      role_family: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  skillClusterDemand: [
    {
      skill_cluster: "Synthetic primary",
      posting_count: 240,
    },
    {
      skill_cluster: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  workArrangementSplit: [
    {
      work_arrangement: "Synthetic primary",
      posting_count: 240,
    },
    {
      work_arrangement: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  employmentTypeSplit: [
    {
      employment_type: "Synthetic primary",
      posting_count: 240,
    },
    {
      employment_type: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  postingPriorityFlags: [
    {
      skill_priority: "Synthetic primary",
      posting_count: 240,
    },
    {
      skill_priority: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  jobStatusSplit: [
    {
      job_status: "Synthetic primary",
      posting_count: 240,
    },
    {
      job_status: "Synthetic secondary",
      posting_count: 120,
    },
  ],
  sourceCoverageByType: [
    {
      source_type: "Job board",
      source_count: 5,
      posting_count: 240,
    },
    {
      source_type: "Company page",
      source_count: 5,
      posting_count: 120,
    },
  ],
  topHiringCompanies: [
    {
      company_name: "Synthetic North",
      posting_count: 200,
    },
    {
      company_name: "Synthetic South",
      posting_count: 160,
    },
  ],
  companySectorSplit: [
    {
      company_sector_tag: "Technology",
      company_count: 15,
    },
    {
      company_sector_tag: "Products",
      company_count: 10,
    },
  ],
  companyCountrySplit: [
    {
      company_country: "SG",
      company_count: 15,
    },
    {
      company_country: "MY",
      company_count: 10,
    },
  ],
};
// i18n-exempt: invented source-shaped data for tests and acceptance captures.
export const DDSS_SOURCE_FIXTURES: Record<string, Record<string, unknown>[]> = {
  totals: [
    {
      country_code: "SG",
      demand_roles: 240,
      overdue_roles: 30,
      critical_roles: 20,
      high_roles: 40,
      mean_aging_days: 18.5,
    },
  ],
  gapFunnel: [
    {
      role_status: "GAP",
      role_count: 100,
    },
    {
      role_status: "Proposed",
      role_count: 80,
    },
    {
      role_status: "Confirming",
      role_count: 60,
    },
  ],
  countryCounts: [
    {
      country_code: "SG",
      role_count: 240,
    },
  ],
  channelCounts: [
    {
      fulfillment_channel: "Recruiting",
      role_count: 120,
    },
    {
      fulfillment_channel: "Internal",
      role_count: 80,
    },
    {
      fulfillment_channel: "Contractor",
      role_count: 40,
    },
  ],
  priorityCounts: [
    {
      priority: "Critical",
      role_count: 20,
    },
    {
      priority: "High",
      role_count: 40,
    },
    {
      priority: "Normal",
      role_count: 180,
    },
  ],
  skillDemand: [
    {
      skill_category_group: "Synthetic cloud",
      role_count: 120,
    },
    {
      skill_category_group: "Synthetic data",
      role_count: 90,
    },
    {
      skill_category_group: "Synthetic security",
      role_count: 30,
    },
  ],
  recruitingStatus: [
    {
      role_status: "GAP",
      role_count: 40,
    },
    {
      role_status: "Proposed",
      role_count: 50,
    },
    {
      role_status: "Confirming",
      role_count: 30,
    },
  ],
  recruitingPriority: [
    {
      priority: "Critical",
      role_count: 20,
    },
    {
      priority: "High",
      role_count: 40,
    },
    {
      priority: "Normal",
      role_count: 60,
    },
  ],
  recruitingSkills: [
    {
      skill_category_group: "Synthetic cloud",
      role_count: 120,
    },
  ],
  recruitingClients: [
    {
      deal_client_group: "Synthetic North",
      role_count: 120,
      gap_roles: 40,
      aging_roles: 30,
    },
  ],
  urgentStatus: [
    {
      role_status: "GAP",
      role_count: 100,
    },
    {
      role_status: "Proposed",
      role_count: 20,
    },
  ],
  urgentPriority: [
    {
      priority: "Critical",
      role_count: 20,
    },
    {
      priority: "High",
      role_count: 40,
    },
    {
      priority: "Normal",
      role_count: 60,
    },
  ],
  urgentSkills: [
    {
      skill_category_group: "Synthetic cloud",
      role_count: 60,
    },
    {
      skill_category_group: "Synthetic data",
      role_count: 30,
    },
    {
      skill_category_group: "Synthetic security",
      role_count: 30,
    },
  ],
  urgentClients: [
    {
      deal_client_group: "Synthetic North",
      role_count: 60,
      gap_roles: 40,
      aging_roles: 30,
    },
    {
      deal_client_group: "Synthetic South",
      role_count: 60,
      gap_roles: 60,
      aging_roles: 0,
    },
  ],
  clientHotspots: [
    {
      deal_client_group: "Synthetic North",
      role_count: 120,
      gap_roles: 40,
      aging_roles: 30,
    },
    {
      deal_client_group: "Synthetic South",
      role_count: 120,
      gap_roles: 60,
      aging_roles: 0,
    },
  ],
  priorityClients: [
    {
      deal_client_group: "Synthetic North",
      role_count: 60,
      gap_roles: 40,
      aging_roles: 30,
    },
  ],
  clusterGap: [
    {
      skill_cluster: "Synthetic cloud",
      open_roles: 120,
      with_pipeline: 80,
      coverage_percent: 66.7,
    },
    {
      skill_cluster: "Synthetic data",
      open_roles: 90,
      with_pipeline: 0,
      coverage_percent: 0.0,
    },
    {
      skill_cluster: "Synthetic security",
      open_roles: 30,
      with_pipeline: 0,
      coverage_percent: 0.0,
    },
  ],
  sectorPulse: [
    {
      cluster: "Synthetic cloud",
      open_roles: 120,
      gap_roles: 40,
      gap_percent: 33.3,
      priority_account_count: 60,
    },
    {
      cluster: "Synthetic data",
      open_roles: 90,
      gap_roles: 30,
      gap_percent: 33.3,
      priority_account_count: 0,
    },
    {
      cluster: "Synthetic security",
      open_roles: 30,
      gap_roles: 30,
      gap_percent: 100.0,
      priority_account_count: 0,
    },
  ],
  skillHeatmap: [
    {
      skill_category_group: "Synthetic cloud",
      open_roles: 120,
      gap_roles: 40,
    },
    {
      skill_category_group: "Synthetic data",
      open_roles: 90,
      gap_roles: 30,
    },
    {
      skill_category_group: "Synthetic security",
      open_roles: 30,
      gap_roles: 30,
    },
  ],
  agingPressure: [
    {
      aging_band: "0\u201329 days",
      role_count: 210,
    },
    {
      aging_band: "30\u201359 days",
      role_count: 30,
    },
  ],
  actionSignals: [
    {
      label: "GAP fulfillment",
      role_count: 100,
    },
    {
      label: "Critical and high demand",
      role_count: 60,
    },
    {
      label: "30+ day aging",
      role_count: 30,
    },
    {
      label: "Recruiting channel",
      role_count: 120,
    },
  ],
};
export function marketFixtureRows(moduleId: MarketModule, country = "SG"): BettyRow[] {
  const source = moduleId === "ddss-sea" ? DDSS_SOURCE_FIXTURES : MARKET_SOURCE_FIXTURES;
  const common = {
    country_code: country,
    sector_scope: "all",
    snapshot_at: "2026-11-16T00:00:00Z",
    withheld: false,
  };
  return [
    { ...common, slice_key: "__scope__", row_key: "__scope__", scope_marker: true, payload: "{}" },
    ...Object.entries(source).flatMap(([slice, rows]) =>
      rows.map((payload, index) => ({
        ...common,
        slice_key: slice,
        row_key: `${slice}-${index}`,
        scope_marker: false,
        payload: JSON.stringify(payload),
      })),
    ),
  ];
}
