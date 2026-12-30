/** Invented source-shaped aggregates for tests and explicitly labelled synthetic captures. */
import type { BettyRow } from "./tables-source";
import { buildPlanningData, type PlanningData } from "./planning";
import { buildScopedReadinessData } from "./readiness";
import { READINESS_TABLE_FIXTURES } from "./readiness-fixtures";
import { buildMarketData } from "./market";
import { marketFixtureRows } from "./market-fixtures";

// i18n-exempt: Imported ATP metric key, not UI copy.
const ENDING_FTE = "Ending FTE";
// i18n-exempt: Imported attrition metric key, not UI copy.
const VOLUNTARY = "Voluntary attrition";

// i18n-exempt: synthetic data labels, never production copy.
export const PLANNING_SOURCE_FIXTURES: Record<string, Record<string, unknown>[]> = {
  atpKpisV2: [
    { label: ENDING_FTE, metric: ENDING_FTE, period: "FY27", count: 1200, unit: "count" },
    { label: ENDING_FTE, metric: ENDING_FTE, period: "FY26", count: 1100, unit: "count" },
    { label: "Total Joiners", metric: "Total Joiners", period: "FY27", count: 240, unit: "count" },
    {
      label: "Total Attrition",
      metric: "Total Attrition",
      period: "FY27",
      count: 100,
      unit: "count",
    },
    {
      label: "Voluntary Attrition",
      metric: "Voluntary Attrition",
      period: "FY27",
      count: 70,
      unit: "count",
    },
  ],
  partnerFte: [
    { label: "Technology", metric: ENDING_FTE, period: "FY25", count: 480, unit: "count" },
    { label: "Technology", metric: ENDING_FTE, period: "FY26", count: 500, unit: "count" },
    { label: "Technology", metric: ENDING_FTE, period: "FY27", count: 600, unit: "count" },
    { label: "Operations", metric: ENDING_FTE, period: "FY27", count: 400, unit: "count" },
  ],
  currentPyramid: [
    { label: "MD", count: 100, unit: "count" },
    { label: "Senior Manager", count: 200, unit: "count" },
    { label: "Manager", count: 400, unit: "count" },
  ],
  partnerAttrition: [
    {
      label: "Technology",
      metric: VOLUNTARY,
      period: "3 months",
      count: 600,
      value: 0.04,
      unit: "ratio",
    },
    {
      label: "Operations",
      metric: VOLUNTARY,
      period: "3 months",
      count: 400,
      value: 0.03,
      unit: "ratio",
    },
  ],
  leversV2: [
    { label: "Build", value: 40, unit: "percent" },
    { label: "Buy", value: 30, unit: "percent" },
    { label: "Borrow", value: 15, unit: "percent" },
    { label: "Rent", value: 10, unit: "percent" },
    { label: "Bot", value: 5, unit: "percent" },
  ],
  themeMap: [
    {
      label: "growth",
      section_order: 1,
      title: "Synthetic growth",
      metric: "Themes",
      count: 8,
      unit: "count",
    },
    {
      label: "lighthouse",
      section_order: 2,
      title: "Synthetic lighthouse",
      metric: "Themes",
      count: 5,
      unit: "count",
    },
  ],
  pipelineThemes: [
    {
      label: "Synthetic AI platforms",
      section: "growth",
      metric: "Priced deals",
      period: "FY27",
      count: 10,
      value: 150000000,
      unit: "currency",
    },
    {
      label: "Synthetic cloud growth",
      section: "growth",
      metric: "Priced deals",
      period: "FY27",
      count: 8,
      value: 80000000,
      unit: "currency",
    },
    {
      label: "Synthetic AI platforms",
      section: "growth",
      metric: "Priced deals",
      period: "FY28 & beyond", // i18n-exempt: synthetic planning fixture data, not component copy
      count: 6,
      value: 200000000,
      unit: "currency",
    },
  ],
};

export function planningFixtureRows(country = "SG"): BettyRow[] {
  return [
    {
      country_code: country,
      sector_scope: "all",
      slice_key: "__scope__",
      row_key: "__scope__",
      payload: "{}",
      withheld: false,
      snapshot_at: "2026-11-16T00:00:00Z",
      scope_marker: true,
    },
    ...Object.entries(PLANNING_SOURCE_FIXTURES).flatMap(([slice_key, rows]) =>
      rows.map((payload, index) => ({
        country_code: country,
        sector_scope: "all",
        slice_key,
        row_key: `${slice_key}-${index}`,
        payload: JSON.stringify(payload),
        withheld: false,
        snapshot_at: "2026-11-16T00:00:00Z",
        scope_marker: false,
      })),
    ),
  ];
}

/** Synthetic withdrawn plan plus a retained legacy share that must be ignored before parsing. */
export function withheldPlanningFixtureRows(country = "SG"): BettyRow[] {
  const rows = planningFixtureRows(country);
  return [
    ...rows.map((row) => {
      if (row.slice_key !== "atpKpisV2") return row;
      const payload = JSON.parse(String(row.payload));
      // i18n-exempt: Synthetic ATP metric key.
      return payload.metric === "Total Joiners"
        ? { ...row, payload: JSON.stringify({ ...payload, count: 37 }) }
        : row;
    }),
    {
      ...rows.find((row) => row.slice_key === "leversV2")!,
      slice_key: "levers",
      row_key: "legacy-share",
      payload: "not-json",
    },
  ];
}

export function planningFixtureData(country = "SG"): PlanningData {
  return {
    ...buildPlanningData(planningFixtureRows(country), country),
    skills: buildScopedReadinessData(
      READINESS_TABLE_FIXTURES.map((row) => ({ ...row, country_code: country })),
      country,
    ),
    demand: buildMarketData(marketFixtureRows("ddss-sea", country), country),
  };
}
