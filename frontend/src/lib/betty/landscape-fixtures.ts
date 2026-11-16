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
