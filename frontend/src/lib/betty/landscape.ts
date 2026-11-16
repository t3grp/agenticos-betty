import { z } from "zod";

import type { BettyRow } from "./tables-source";

export type LandscapePoint = { label: string; count: number | null; percent: number | null };
export type LandscapeLink = { source: string; target: string; count: number | null };
export type LandscapeData = {
  panels: Record<string, LandscapePoint[]>;
  matrix?: { level: string; industry: string; count: number | null }[];
  metrics: Record<string, number | null>;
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

const DIAGNOSTIC_PANELS: Record<string, string> = {
  "reinvention-partner-level-1": "partner",
  "management-level-group": "management",
  "employee-type": "employeeType",
  "job-family-group": "jobFamily",
  "job-profile": "jobProfile",
  "fte-bands": "fte",
  "manager-span": "managerSpan",
  "months-at-level-bands": "timeAtLevel",
};

const diagnosticsSchema = z.object({
  chartGroups: z.array(
    z.object({
      charts: z.array(
        z.object({
          id: z.string(),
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
  for (const row of input.demographics) {
    const panel = mixPanels[String(row.mix_type)];
    if (panel)
      (panels[panel] ??= []).push(landscapePoint(String(row.label), row.count, row.percent));
  }
  if (input.diagnostics !== null) {
    const diagnostics = diagnosticsSchema.parse(input.diagnostics);
    for (const chart of diagnostics.chartGroups.flatMap((group) => group.charts)) {
      const panel = DIAGNOSTIC_PANELS[chart.id];
      if (!panel) continue;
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
  const links = (column: string): LandscapeLink[] =>
    parseLandscapeRows(input.structure[column]).map((row) => ({
      source: String(row.source),
      target: String(row.target),
      count: landscapeCount(row.count),
    }));
  return {
    panels,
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
