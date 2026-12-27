import { z } from "zod";

import type { BettyRow } from "./tables-source";

export type LandscapePoint = {
  label: string;
  displayCopy?: "mobilityOnGcp" | "mobilityOffGcp" | "programme";
  displayValue?: string;
  count: number | null;
  percent: number | null;
  value?: number | null;
  mdCount?: number | null;
  nonMdCount?: number | null;
  withheld?: boolean;
  pooled?: boolean;
};
export type LandscapeRoleDemand = {
  label: string;
  count: number | null;
  previous: number | null;
  change: number | null;
  status: string;
  start: string;
  end: string;
  withheld: boolean;
};
export type LandscapeContractor = {
  asOf: string;
  total: number | null;
  ending90: number | null;
  serviceGroups: LandscapePoint[];
  endBands: LandscapePoint[];
};
export type LandscapeLink = { source: string; target: string; count: number | null };
export type LandscapeData = {
  panels: Record<string, LandscapePoint[]>;
  matrix?: { level: string; industry: string; count: number | null }[];
  metrics: Record<string, number | null>;
  roleDemand: LandscapeRoleDemand[];
  contractor: LandscapeContractor | null;
  content: { metric: string; count: number | null; people: number | null; withheld: boolean }[];
  atp: { label: string; fy25: number | null; fy26: number | null; fy27: number | null }[];
  comparison: { label: string; supply: number | null; demand: number | null }[];
  /**
   * Canonical role families with visible mapped internal headcount, counted over
   * the whole rollup rather than the ranked comparison rows. Null until loaded,
   * or when no family qualifies.
   */
  mappedRoleFamilies: number | null;
  /** The level every listed Sup-Org unit shares, when they share one. */
  supOrgLevel?: string;
  /** Live mix rollups, when imported: cross-check on the composition rows. */
  mixRollups?: {
    serviceLine: LandscapePoint[];
    workerType: LandscapePoint[];
    industryClusters: LandscapePoint[];
  };
  structure: {
    groupToFamily: LandscapeLink[];
    familyToProfile: LandscapeLink[];
    total: number | null;
    partial: boolean;
  };
};

const rowsSchema = z.array(z.record(z.string(), z.unknown()));

/** JSONB is imported into Tables as JSON text. Invalid cells are load errors. */
export function parseLandscapeRows(value: unknown): Record<string, unknown>[] {
  if (value == null || value === "") return [];
  return rowsSchema.parse(typeof value === "string" ? JSON.parse(value) : value);
}

export function landscapeCount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 5 ? number : null;
}

export function landscapePoint(label: string, count: unknown, percent?: unknown): LandscapePoint {
  const visible = landscapeCount(count);
  return {
    label,
    count: visible,
    percent:
      visible !== null && percent != null && Number.isFinite(Number(percent))
        ? Number(percent)
        : null,
  };
}

/** A count that must stay hidden: one to four people, or one the import withheld. Zero holds nobody. */
function isHiddenCount(value: unknown): boolean {
  const missing = value == null || value === "";
  return landscapeCount(value) === null && (missing || Number(value) !== 0);
}

const DIAGNOSTIC_PANELS: Record<string, string> = {
  "reinvention-partner-level-1": "partner",
  "management-level-group": "management",
  "employee-type": "employeeType",
  "job-family-group": "jobFamily",
  "job-profile": "jobProfile",
  "fte-bands": "fte",
  "manager-span": "managerSpan",
  "months-at-level-bands": "timeAtLevel",
  "top-skills": "skills",
  "specialization-branches": "specialisation",
};

const diagnosticsSchema = z.object({
  chartGroups: z.array(
    z.object({
      charts: z.array(
        z.object({
          id: z.string(),
          title: z.string().optional(),
          rows: rowsSchema,
        }),
      ),
    }),
  ),
});

/** Convert only known aggregate fields. Never infer a hidden count from a share. */
export function buildLandscapeData(input: {
  composition: BettyRow;
  metrics: BettyRow[];
  structure: BettyRow;
  diagnostics: unknown;
  demographics: BettyRow[];
  matrix: BettyRow[];
}): LandscapeData {
  const panels: Record<string, LandscapePoint[]> = {};
  const compositionPanels = [
    ["service_rows", "service", "service_line"],
    ["role_family_rows", "roleFamily", "role_family"],
    ["job_family_group_rows", "jobFamily", "label"],
    ["industry_cluster_rows", "industryClusters", "leadership_cluster"],
    ["worker_type_rows", "workforce", "worker_type"],
  ] as const;
  for (const [column, panel, label] of compositionPanels) {
    panels[panel] = parseLandscapeRows(input.composition[column]).map((row) =>
      landscapePoint(String(row[label] ?? ""), row.headcount, row.share),
    );
  }
  // Shares require a complete, visible denominator. Suppressed buckets never become zero.
  const workforce = panels.workforce ?? [];
  if (workforce.length && workforce.every((row) => row.count !== null)) {
    const total = workforce.reduce((sum, row) => sum + row.count!, 0);
    panels.workforce = workforce.map((row) => ({ ...row, percent: (row.count! / total) * 100 }));
  }
  const mixPanels: Record<string, string> = {
    tenure: "tenure",
    employee_type: "employeeType",
    industry: "industry",
    learning: "learning",
  };
  const mixCounts: Record<string, unknown[]> = {};
  for (const row of input.demographics) {
    const panel = mixPanels[String(row.mix_type)];
    if (!panel) continue;
    (panels[panel] ??= []).push(landscapePoint(String(row.label), row.count, row.percent));
    (mixCounts[panel] ??= []).push(row.count);
  }
  if (input.diagnostics !== null) {
    const diagnostics = diagnosticsSchema.parse(input.diagnostics);
    for (const chart of diagnostics.chartGroups.flatMap((group) => group.charts)) {
      const panel =
        // i18n-exempt: exact imported workbook chart title used as a data key.
        chart.title === "Client and diamond coverage" ? "diamond" : DIAGNOSTIC_PANELS[chart.id];
      if (!panel) continue;
      mixCounts[panel] = chart.rows.map((row) => row.count);
      panels[panel] = chart.rows.slice(0, 10).map((row) => {
        const count = landscapeCount(row.count);
        return landscapePoint(
          String(row.label ?? ""),
          count === null ? null : panel === "managerSpan" ? row.value : count,
          row.percent,
        );
      });
    }
  }
  // The visible shares and the headcount on the page give back a hidden row, so one withholds them all.
  for (const panel of Object.values(mixPanels))
    if (mixCounts[panel]?.some(isHiddenCount))
      panels[panel] = panels[panel]!.map((row) => ({
        ...row,
        count: null,
        percent: null,
        withheld: true,
      }));
  const links = (column: string): LandscapeLink[] =>
    parseLandscapeRows(input.structure[column]).map((row) => ({
      source: String(row.source),
      target: String(row.target),
      count: landscapeCount(row.count),
    }));
  return {
    panels,
    roleDemand: [],
    contractor: null,
    content: [],
    atp: [],
    comparison: [],
    mappedRoleFamilies: null,
    matrix: input.matrix.map((row) => ({
      level: String(row.level_label),
      industry: String(row.industry),
      count: landscapeCount(row.count),
    })),
    metrics: Object.fromEntries(
      input.metrics.map((row) => [String(row.table_name), landscapeCount(row.count)]),
    ),
    structure: {
      groupToFamily: links("group_to_family"),
      familyToProfile: links("family_to_profile"),
      total: landscapeCount(input.structure.total),
      partial: input.structure.partial === true,
    },
  };
}

/** Fixed columns of the seven aggregate-only import contracts. */
export const LANDSCAPE_NATIVE_TABLES = {
  career: {
    name: "agg_sg_landscape_career",
    columns: [
      "country_code",
      "sector_scope",
      "metric",
      "label",
      "current_count",
      "sort_order",
      "percent",
      "pooled",
      "withheld",
    ],
  },
  mdRatio: {
    name: "agg_sg_landscape_md_ratio",
    columns: [
      "country_code",
      "sector_scope",
      "partner",
      "md_count",
      "non_md_count",
      "total_hc",
      "md_share",
      "md_to_non_md",
      "pooled",
      "withheld",
    ],
  },
  roleDemand: {
    name: "agg_sg_landscape_role_demand",
    columns: [
      "country_code",
      "sector_scope",
      "role",
      "role_family",
      "period",
      "period_start",
      "period_end",
      "role_count",
      "trend_status",
      "pooled",
      "withheld",
    ],
  },
  supOrg: {
    name: "agg_sg_landscape_sup_org",
    columns: [
      "country_code",
      "sector_scope",
      "level",
      "org_unit",
      "headcount",
      "pooled",
      "withheld",
    ],
  },
  contractor: {
    name: "agg_sg_landscape_contractor",
    columns: [
      "country_code",
      "sector_scope",
      "as_of",
      "metric",
      "label",
      "count",
      "pooled",
      "withheld",
    ],
  },
  content: {
    name: "agg_sg_landscape_content",
    columns: ["country_code", "sector_scope", "metric", "count", "people", "pooled", "withheld"],
  },
  retention: {
    name: "agg_sg_landscape_retention",
    columns: ["country_code", "sector_scope", "signal", "value", "headcount", "pooled", "withheld"],
  },
} as const;
export type LandscapeNativeRows = Record<keyof typeof LANDSCAPE_NATIVE_TABLES, BettyRow[]>;

/** Keyed imports retain absent old rows, so every scope publishes a fresh marker. */
export function latestLandscapeSnapshot(rows: BettyRow[]): BettyRow[] {
  const newest = rows
    .map((row) => String(row.snapshot_at ?? ""))
    .sort()
    .at(-1);
  if (!newest) return [];
  return rows.filter((row) => row.snapshot_at === newest && row.scope_marker !== true);
}

function aggregatePoint(
  label: string | Pick<LandscapePoint, "label" | "displayCopy" | "displayValue">,
  row: BettyRow,
  countField: string,
  percentField?: string,
): LandscapePoint {
  const labelText = typeof label === "string" ? label : label.label;
  return {
    ...landscapePoint(
      labelText,
      row.withheld === true ? null : row[countField],
      percentField ? row[percentField] : null,
    ),
    ...(typeof label === "string" ? {} : label),
    pooled: row.pooled === true,
    withheld: row.withheld === true,
  };
}

/** Contract end bands as the import names them, in time order. */
export const CONTRACT_END_BANDS = ["d0_30", "d31_60", "d61_90"] as const;

/**
 * Apply already suppressed aggregate cells without reconstructing hidden totals.
 * `ownsDemographics` is false for a country the native tables do not cover: its tenure,
 * employee type and industry stay as the demographic rollup gave them.
 */
export function attachLandscapeNative(
  data: LandscapeData,
  rows: LandscapeNativeRows,
  ownsDemographics = true,
): LandscapeData {
  const ordered = [...rows.career].sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  for (const [metric, panel] of [
    ["career", "career"],
    ["tenure", "tenure"],
    ["employee_type", "employeeType"],
    ["industry", "industry"],
  ] as const) {
    if (metric !== "career" && !ownsDemographics) continue;
    data.panels[panel] = ordered
      .filter((row) => row.metric === metric)
      .map((row) => aggregatePoint(String(row.label), row, "current_count", "percent"));
  }
  data.panels.mdRatio = rows.mdRatio.map((row) => ({
    ...aggregatePoint(String(row.partner), row, "total_hc"),
    value: row.withheld === true || row.md_to_non_md == null ? null : Number(row.md_to_non_md),
    mdCount: visibleNativeCount(row, "md_count"),
    nonMdCount: visibleNativeCount(row, "non_md_count"),
  }));
  const units = [...rows.supOrg]
    .sort((a, b) => Number(b.headcount ?? -1) - Number(a.headcount ?? -1))
    .slice(0, 10);
  const oneLevel = new Set(units.map((row) => row.level)).size === 1;
  if (oneLevel) data.supOrgLevel = String(units[0]!.level);
  const names = units.map((row) =>
    splitSupOrgName((oneLevel ? "" : String(row.level) + ": ") + String(row.org_unit)),
  );
  data.panels.supOrg = units.map((row, index) => {
    const unit = names[index]!;
    const duplicate = names.filter((other) => other.name === unit.name).length > 1;
    return aggregatePoint(
      unit.name + (duplicate && unit.manager ? " \u00b7 " + unit.manager : ""),
      row,
      "headcount",
    );
  });
  const rolePairs = new Map<string, { current?: BettyRow; prior?: BettyRow }>();
  for (const row of rows.roleDemand) {
    const key = JSON.stringify([row.role, row.role_family]);
    const pair = rolePairs.get(key) ?? {};
    if (row.period === "current") pair.current = row;
    if (row.period === "prior") pair.prior = row;
    rolePairs.set(key, pair);
  }
  data.roleDemand = [...rolePairs.values()]
    .flatMap((pair) => {
      if (!pair.current) return [];
      const row = pair.current;
      const current = row.withheld === true ? null : landscapeCount(row.role_count);
      const prior = pair.prior?.withheld === true ? null : landscapeCount(pair.prior?.role_count);
      return [
        {
          label: String(row.role),
          count: current,
          previous: prior,
          change:
            row.trend_status === "trend" && current !== null && prior !== null
              ? ((current - prior) / prior) * 100
              : null,
          status: String(row.trend_status),
          start: String(row.period_start),
          end: String(row.period_end),
          withheld: row.withheld === true,
        },
      ];
    })
    .sort((a, b) => (b.count ?? -1) - (a.count ?? -1))
    .slice(0, 30);
  data.panels.roleDemand = data.roleDemand.map((row) => ({
    label: row.label,
    count: row.count,
    percent: null,
    withheld: row.withheld,
  }));
  data.panels.mobility = rows.retention
    // i18n-exempt: exact imported aggregate signal name.
    .filter((row) => row.signal !== "Key Talent Indicator")
    .map((row) =>
      aggregatePoint(retentionLabel(String(row.signal), String(row.value)), row, "headcount"),
    );
  data.panels.keyTalent = rows.retention
    // i18n-exempt: exact imported aggregate signal name.
    .filter((row) => row.signal === "Key Talent Indicator")
    .map((row) =>
      aggregatePoint(retentionLabel(String(row.signal), String(row.value)), row, "headcount"),
    );
  data.content = rows.content.map((row) => ({
    metric: String(row.metric),
    count: row.withheld === true ? null : landscapeCount(row.count),
    people: row.withheld === true ? null : landscapeCount(row.people),
    withheld: row.withheld === true,
  }));
  if (rows.contractor.length) {
    data.contractor = {
      asOf: String(rows.contractor[0]?.as_of ?? ""),
      total: visibleNativeCount(
        rows.contractor.find((row) => row.metric === "active_total"),
        "count",
      ),
      ending90: visibleNativeCount(
        rows.contractor.find((row) => row.metric === "ending90"),
        "count",
      ),
      serviceGroups: rows.contractor
        .filter((row) => row.metric === "service_group")
        .map((row) => aggregatePoint(String(row.label), row, "count")),
      endBands: rows.contractor
        .filter((row) => row.metric === "end_band")
        .sort((a, b) => endBandOrder(a.label) - endBandOrder(b.label))
        .map((row) => aggregatePoint(String(row.label), row, "count")),
    };
  }
  return data;
}

/**
 * Attach the live mix rollups as their own panels. They cross-check the
 * composition rows (service/worker-type/industry-cluster) for sector "all";
 * an empty rollup leaves the composition panel in place, never a zero.
 */
export function attachLandscapeMixRollups(
  data: LandscapeData,
  points: {
    serviceLine: LandscapePoint[];
    workerType: LandscapePoint[];
    industryClusters: LandscapePoint[];
  },
): LandscapeData {
  data.mixRollups = points;
  if (points.serviceLine.length) data.panels.serviceLine = points.serviceLine;
  if (points.workerType.length) data.panels.workerType = points.workerType;
  if (points.industryClusters.length) data.panels.industryClusters = points.industryClusters;
  return data;
}

function endBandOrder(label: unknown): number {
  return CONTRACT_END_BANDS.findIndex((band) => band === label);
}

function visibleNativeCount(row: BettyRow | undefined, column: string): number | null {
  return !row || row.withheld === true ? null : landscapeCount(row[column]);
}

function retentionLabel(
  signal: string,
  value: string,
): Pick<LandscapePoint, "label" | "displayCopy" | "displayValue"> {
  // Match source values here; the view translates fixed display labels from the gated catalog.
  if (/^mobility \(gcp\)$/i.test(signal)) {
    if (/^(yes|y)$/i.test(value))
      return { label: `${signal}: ${value}`, displayCopy: "mobilityOnGcp" };
    if (/^(no|n)$/i.test(value))
      return { label: `${signal}: ${value}`, displayCopy: "mobilityOffGcp" };
  }
  if (/programme/i.test(signal))
    return {
      label: `${signal}: ${value}`,
      displayCopy: "programme",
      displayValue: value.replace(/^P\d+\s*-\s*/, ""),
    };
  return { label: `${signal}: ${value}` };
}

function splitSupOrgName(raw: string): { name: string; manager: string | null } {
  const text = raw.trim();
  if (!text.endsWith(")")) return { name: text, manager: null };
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ")") depth++;
    else if (text[i] === "(" && --depth === 0) {
      const name = text.slice(0, i).trim();
      const manager = text
        .slice(i + 1, -1)
        .replace(/\s*\(Inherited\)$/i, "")
        .replace(/^(.+?) \(\1\)$/, "$1")
        .trim();
      return name ? { name, manager: manager || null } : { name: text, manager: null };
    }
  }
  return { name: text, manager: null };
}
