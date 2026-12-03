import type { BettyRow } from "./tables-source";

/** Synthetic aggregate cells for unit tests and isolated visual previews. No client records. */
// i18n-exempt: synthetic table-cell values for tests and isolated previews, not product copy.
export const LANDSCAPE_TABLE_FIXTURES: Record<string, BettyRow[]> = {
  source_files: [
    {
      source_file_id: "synthetic-source",
      source_family: "employee_headcount",
      snapshot_date: "2026-11-01",
      ingested_at: "2026-11-01T00:00:00Z",
    },
  ],
  agg_landscape_composition: [
    {
      country_code: "SG",
      sector: "all",
      service_rows: JSON.stringify([
        { service_line: "Synthetic delivery", headcount: 80, share: 80 },
      ]),
      worker_type_rows: JSON.stringify([
        { worker_type: "employee", headcount: 80 },
        { worker_type: "contingent", headcount: 20 },
      ]),
      industry_cluster_rows: JSON.stringify([
        { leadership_cluster: "HMPS", headcount: 60 },
        { leadership_cluster: "MNC", headcount: null },
      ]),
      role_family_rows: JSON.stringify([
        { role_family: "Synthetic engineering", headcount: 60, share: 60 },
        { role_family: "Synthetic advisory", headcount: null, share: null },
      ]),
      job_family_group_rows: JSON.stringify([
        { label: "Synthetic technology", headcount: 60, share: 60 },
      ]),
    },
  ],
  agg_dashboard_metrics_by_sector: [
    { country_code: "SG", sector: "all", table_name: "people", count: 100 },
    { country_code: "SG", sector: "all", table_name: "person_skills", count: 240 },
    { country_code: "SG", sector: "all", table_name: "learning_enrolments", count: 120 },
    { country_code: "SG", sector: "all", table_name: "job_postings", count: null },
    { country_code: "TH", sector: "big", table_name: "people", count: 25 },
  ],
  agg_job_family_structure: [
    {
      country_code: "SG",
      sector: "all",
      total: 95,
      partial: true,
      group_to_family: JSON.stringify([
        { source: "Synthetic technology", target: "Synthetic engineering", count: 60 },
        { source: "Synthetic advisory", target: "Synthetic consulting", count: 35 },
      ]),
      family_to_profile: JSON.stringify([
        { source: "Synthetic engineering", target: "Synthetic developer", count: 60 },
      ]),
    },
  ],
  headcount_workbook_diagnostics: [
    {
      scope: "SG",
      source_file_id: "synthetic-source",
      payload: JSON.stringify({
        snapshotDate: "2026-11-01",
        generatedAt: "2026-11-01T00:00:00Z",
        chartGroups: [
          {
            charts: [
              {
                id: "reinvention-partner-level-1",
                rows: [
                  { label: "Synthetic Core", count: 60, percent: 60 },
                  { label: "Synthetic Talent", count: 40, percent: 40 },
                ],
              },
              {
                id: "management-level-group",
                rows: [
                  { label: "Manager", count: 40, percent: 40 },
                  { label: "Consultant", count: 60, percent: 60 },
                ],
              },
              {
                id: "employee-type",
                rows: [
                  { label: "Permanent", count: 80, percent: 80 },
                  { label: "Fixed term", count: 20, percent: 20 },
                ],
              },
              {
                id: "job-profile",
                rows: [{ label: "Synthetic developer", count: 60, percent: 60 }],
              },
              { id: "fte-bands", rows: [{ label: "1 FTE", count: 80, percent: 80 }] },
              {
                id: "months-at-level-bands",
                rows: [{ label: "Under 2 years", count: 55, percent: 55 }],
              },
              {
                id: "manager-span",
                rows: [{ label: "1-5 reports", count: 12, value: 60, percent: 60 }],
              },
            ],
          },
        ],
      }),
    },
  ],
  dashboard_demographic_mix_rollup: [
    {
      country_code: "SG",
      mix_type: "industry",
      label: "Synthetic public service",
      count: 60,
      percent: 60,
      sort_order: 1,
    },
    {
      country_code: "SG",
      mix_type: "industry",
      label: "Synthetic financial services",
      count: 40,
      percent: 40,
      sort_order: 2,
    },
  ],
  dashboard_industry_heatmap_count_rollup: [
    { country_code: "SG", level_label: "CL6", industry: "Synthetic public service", count: 20 },
    { country_code: "SG", level_label: "CL9", industry: "Synthetic public service", count: 40 },
    { country_code: "SG", level_label: "CL6", industry: "Synthetic financial services", count: 15 },
    { country_code: "SG", level_label: "CL9", industry: "Synthetic financial services", count: 25 },
  ],
};

const syntheticScope = {
  country_code: "SG",
  sector_scope: "all",
  pooled: false,
  withheld: false,
  snapshot_at: "2026-11-01T00:00:00.000000Z",
  scope_marker: false,
};
// i18n-exempt: invented aggregate table cells for tests and labelled synthetic previews.
Object.assign(LANDSCAPE_TABLE_FIXTURES, {
  agg_sg_landscape_career: [
    ...[
      ["MD / Director", 10],
      ["Manager", 40],
      ["Consultant", 40],
      ["Analyst", 10],
    ].map(([label, count], index) => ({
      ...syntheticScope,
      metric: "career",
      label,
      current_count: count,
      percent: count,
      sort_order: index,
    })),
    ...[
      ["Permanent", 80],
      ["Fixed term", 20],
    ].map(([label, count], index) => ({
      ...syntheticScope,
      metric: "employee_type",
      label,
      current_count: count,
      percent: count,
      sort_order: index,
    })),
    ...[
      ["Synthetic public service", 60],
      ["Synthetic financial services", 40],
    ].map(([label, count], index) => ({
      ...syntheticScope,
      metric: "industry",
      label,
      current_count: count,
      percent: count,
      sort_order: index,
    })),
    ...[
      ["< 2 years", 30],
      ["2-5 years", 50],
      ["5-10 years", 20],
    ].map(([label, count], index) => ({
      ...syntheticScope,
      metric: "tenure",
      label,
      current_count: count,
      percent: count,
      sort_order: index,
    })),
    {
      ...syntheticScope,
      country_code: "TH",
      sector_scope: "big",
      metric: "career",
      label: "Manager",
      current_count: 25,
      percent: 100,
      sort_order: 1,
    },
  ],
  agg_sg_landscape_md_ratio: [
    {
      ...syntheticScope,
      partner: "Synthetic Core",
      md_count: 5,
      non_md_count: 55,
      total_hc: 60,
      md_share: 8.3,
      md_to_non_md: 11,
    },
    {
      ...syntheticScope,
      partner: "Synthetic Talent",
      md_count: 5,
      non_md_count: 35,
      total_hc: 40,
      md_share: 12.5,
      md_to_non_md: 7,
    },
  ],
  agg_sg_landscape_role_demand: [
    {
      ...syntheticScope,
      role: "Synthetic developer",
      role_family: "Engineering",
      period: "current",
      period_start: "2026-10-02",
      period_end: "2026-11-01",
      role_count: 25,
      trend_status: "trend",
    },
    {
      ...syntheticScope,
      role: "Synthetic developer",
      role_family: "Engineering",
      period: "prior",
      period_start: "2026-09-02",
      period_end: "2026-10-02",
      role_count: 20,
      trend_status: "trend",
    },
    {
      ...syntheticScope,
      role: "Synthetic analyst",
      role_family: "Analytics",
      period: "current",
      period_start: "2026-10-02",
      period_end: "2026-11-01",
      role_count: 15,
      trend_status: "trend",
    },
    {
      ...syntheticScope,
      role: "Synthetic analyst",
      role_family: "Analytics",
      period: "prior",
      period_start: "2026-09-02",
      period_end: "2026-10-02",
      role_count: 10,
      trend_status: "trend",
    },
  ],
  agg_sg_landscape_sup_org: [
    { ...syntheticScope, level: "Level 3", org_unit: "Synthetic delivery", headcount: 60 },
    { ...syntheticScope, level: "Level 4", org_unit: "Synthetic engineering", headcount: 40 },
  ],
  agg_sg_landscape_contractor: [
    {
      ...syntheticScope,
      as_of: "2026-11-01",
      metric: "active_total",
      count: 20,
    },
    {
      ...syntheticScope,
      as_of: "2026-11-01",
      metric: "ending90",
      label: "Ending within 90 days",
      count: 10,
    },
    {
      ...syntheticScope,
      as_of: "2026-11-01",
      metric: "service_group",
      label: "Synthetic delivery",
      count: 12,
    },
    {
      ...syntheticScope,
      as_of: "2026-11-01",
      metric: "service_group",
      label: "Synthetic advisory",
      count: 8,
    },
    { ...syntheticScope, as_of: "2026-11-01", metric: "end_band", label: "0-30 days", count: 5 },
    { ...syntheticScope, as_of: "2026-11-01", metric: "end_band", label: "31-60 days", count: 5 },
  ],
  agg_sg_landscape_content: [
    { ...syntheticScope, metric: "person_skills", count: 240, people: 80 },
    { ...syntheticScope, metric: "learning_enrolments", count: 120, people: 60 },
  ],
  agg_sg_landscape_retention: [
    { ...syntheticScope, signal: "Mobility (GCP)", value: "Yes", headcount: 10 },
    { ...syntheticScope, signal: "Mobility (GCP)", value: "No", headcount: 90 },
    {
      ...syntheticScope,
      signal: "Mobility programme",
      value: "P44 - Synthetic programme",
      headcount: 10,
    },
    { ...syntheticScope, signal: "Key Talent Indicator", value: "Yes", headcount: 20 },
    { ...syntheticScope, signal: "Key Talent Indicator", value: "No", headcount: 80 },
  ],
});

/** Synthetic live mix rollups (country scope, sector "all"). */
export const LANDSCAPE_MIX_FIXTURES: Record<string, BettyRow[]> = {
  dashboard_service_line_mix_rollup: [
    {
      country_code: "SG",
      service_line: "Synthetic delivery", // i18n-exempt: synthetic table-cell values for tests, not product copy.
      headcount: 80,
      share: 80,
      rank_order: 1,
      refreshed_at: "2026-11-01",
    }, // i18n-exempt: synthetic table-cell values for tests, not product copy.
    {
      country_code: "SG",
      service_line: "Synthetic advisory", // i18n-exempt: synthetic table-cell values for tests, not product copy.
      headcount: 20,
      share: 20,
      rank_order: 2,
      refreshed_at: "2026-11-01",
    }, // i18n-exempt: synthetic table-cell values for tests, not product copy.
  ],
  dashboard_worker_type_rollup: [
    { country_code: "SG", worker_type: "employee", headcount: 80, rent_signal_count: 0 },
    { country_code: "SG", worker_type: "contingent", headcount: 20, rent_signal_count: 20 },
  ],
  dashboard_industry_cluster_rollup: [
    {
      country_code: "SG",
      leadership_cluster: "HMPS - Public Service Aligned",
      headcount: 60,
      rank_order: 1,
    },
    {
      country_code: "SG",
      leadership_cluster: "MNC - Financial Services",
      headcount: 40,
      rank_order: 2,
    },
  ],
};

/** Synthetic role-family comparison rows (pyramid overlay source). */
export const LANDSCAPE_COMPARISON_FIXTURES: BettyRow[] = [
  {
    country_code: "SG",
    canonical_role_family_key: "synthetic-engineering",
    canonical_role_family_name: "Synthetic Engineering", // i18n-exempt: synthetic table-cell values for tests, not product copy.
    internal_supply: 60,
    external_demand: 25,
  },
  {
    country_code: "SG",
    canonical_role_family_key: "synthetic-advisory",
    canonical_role_family_name: "Data, Ai, And Analytics", // i18n-exempt: synthetic table-cell values for tests, not product copy.
    internal_supply: 40,
    external_demand: 10,
  },
];

/** Synthetic role-family mapping snapshots (≥7 days apart for the change). */
export const LANDSCAPE_SNAPSHOT_FIXTURES: BettyRow[] = [
  {
    snapshot_date: "2026-11-01",
    country_code: "SG",
    mapped_role_family_count: 12,
    captured_at: "2026-11-01T00:00:00Z",
  },
  {
    snapshot_date: "2026-10-20",
    country_code: "SG",
    mapped_role_family_count: 10,
    captured_at: "2026-10-20T00:00:00Z",
  },
  {
    snapshot_date: "2026-10-28",
    country_code: "SG",
    mapped_role_family_count: 11,
    captured_at: "2026-10-28T00:00:00Z",
  },
];
