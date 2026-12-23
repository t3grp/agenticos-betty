import { z } from "zod";

import { latestLandscapeSnapshot } from "./landscape";
import { BETTY_COUNTRIES, type BettyScope } from "./scope";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";

export const READINESS_SLICES = [
  "dashboard_skills_readiness_rollup",
  "agg_career_level_readiness",
  "agg_skill_breadth",
  "agg_capability_adjacency",
  "agg_skills_at_risk",
  "dashboard_learning_capability_rollup",
  "agg_learning_completion_daily",
  "agg_learning_completion_coverage",
  "agg_evidence_source_mix",
] as const;
export type ReadinessSlice = (typeof READINESS_SLICES)[number];
export type ReadinessRow = { key: string; values: Record<string, unknown>; withheld: boolean };
export type ReadinessData = {
  slices: Record<ReadinessSlice, ReadinessRow[]>;
  snapshot: string | null;
  peers: Record<string, ReadinessRow[]>;
};
const payloadSchema = z.record(z.string(), z.unknown());

export function emptyReadiness(): ReadinessData {
  return {
    slices: {
      dashboard_skills_readiness_rollup: [],
      agg_career_level_readiness: [],
      agg_skill_breadth: [],
      agg_capability_adjacency: [],
      agg_skills_at_risk: [],
      dashboard_learning_capability_rollup: [],
      agg_learning_completion_daily: [],
      agg_learning_completion_coverage: [],
      agg_evidence_source_mix: [],
    },
    snapshot: null,
    peers: {},
  };
}

/** Authoritative snapshot markers remove records retained by a keyed import. */
export function buildReadinessData(rows: BettyRow[]): ReadinessData {
  const data = emptyReadiness();
  data.snapshot =
    rows
      .map((row) => String(row.snapshot_at ?? ""))
      .sort()
      .at(-1) || null;
  for (const row of latestLandscapeSnapshot(rows)) {
    const slice = READINESS_SLICES.find((key) => key === row.slice_key);
    // i18n-exempt: diagnostic exception, displayed through the translated load error.
    if (!slice) throw new BettyTableError("Unknown readiness slice");
    const payload = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
    data.slices[slice].push({
      key: String(row.row_key),
      values: payloadSchema.parse(payload),
      withheld: row.withheld === true,
    });
  }
  return data;
}

/** Sector sources do not exist for this module. Never substitute country totals. */
export async function fetchBettyReadiness(scope: BettyScope): Promise<ReadinessData> {
  if (scope.sector !== "all") return emptyReadiness();
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows("agg_readiness_native", {
      columns: [
        "country_code",
        "sector_scope",
        "slice_key",
        "row_key",
        "payload",
        "withheld",
        "snapshot_at",
        "scope_marker",
      ],
      filters: [{ column: "sector_scope", op: "eq", value: "all" }],
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) return buildScopedReadinessData(rows, scope.country);
  }
  // i18n-exempt: diagnostic exception, displayed through the translated load error.
  throw new BettyTableError("Readiness aggregate exceeds Tables paging bound");
}

/** Null stays unknown; scores and percentages are not subject to count thresholds. */
export function readinessNumber(row: ReadinessRow, field: string): number | null {
  if (readinessWithheld(row, field)) return null;
  if (field === "gap_to_target") {
    const current = readinessNumber(row, "readiness_score");
    const target = readinessNumber(row, "target_readiness_score");
    return current === null || target === null ? null : Math.max(0, target - current);
  }
  const value = row.values[field];
  if (value == null || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function readinessWithheld(row: ReadinessRow, field: string): boolean {
  if (field === "gap_to_target")
    return (
      readinessWithheld(row, "readiness_score") || readinessWithheld(row, "target_readiness_score")
    );
  if (DERIVED_FROM_OPERANDS.includes(field) && operandsWithheld(row)) return true;
  return sourceWithheld(row, field);
}

const DERIVED_FROM_OPERANDS = ["readiness_score", "target_readiness_score"];

function sourceWithheld(row: ReadinessRow, field: string): boolean {
  const fields = row.values._withheld_fields;
  return Array.isArray(fields) ? fields.includes(field) : row.withheld;
}

/** Demand or supply is withheld at source, under five, or missing: readiness and target go with them. */
function operandsWithheld(row: ReadinessRow): boolean {
  const operand = (field: string): number | null => {
    if (sourceWithheld(row, field)) return null;
    const value = row.values[field];
    if (value == null || value === "") return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  };
  return isWithheldOperandRow(operand("market_demand"), operand("mapped_supply"));
}

/** Snapshot versions belong to one country; never compare their markers globally. */
export function buildScopedReadinessData(rows: BettyRow[], country: string): ReadinessData {
  const scoped = Object.fromEntries(
    BETTY_COUNTRIES.map(({ code }) => [
      code,
      buildReadinessData(rows.filter((row) => row.country_code === code)),
    ]),
  );
  const data = scoped[country] ?? emptyReadiness();
  data.peers = Object.fromEntries(
    Object.entries(scoped).map(([code, peer]) => [
      code,
      peer.slices.dashboard_skills_readiness_rollup,
    ]),
  );
  return data;
}

// Skills-gap demand-supply quadrant (source: fetchQuadrantRows, M3)

/** Source decision bands over the 0-100 demand/supply indexes. */
/** A count under five, or none, is withheld rather than shown as a number (the chart's rule). */
export function isWithheldCount(value: number | null | undefined): boolean {
  return value === null || value === undefined || !Number.isFinite(value) || value < 5;
}

/**
 * A row whose demand or supply is withheld (under five, or unknown) withholds every metric
 * derived from them: readiness, target, gap, action and reason. The one guard, used where
 * rows are read: the pillar builder and readinessWithheld.
 */
export function isWithheldOperandRow(demand: number | null, supply: number | null): boolean {
  return isWithheldCount(demand) || isWithheldCount(supply);
}

export type ReadinessDecisionKey = "hireUrgently" | "defend" | "monitor" | "deprioritize";

export function decisionForQuadrant(
  demandIndex: unknown,
  supplyIndex: unknown,
): ReadinessDecisionKey {
  const demand = Number(demandIndex || 0);
  const supply = Number(supplyIndex || 0);
  if (demand >= 60 && supply < 45) return "hireUrgently";
  if (demand >= 60 && supply >= 45) return "defend";
  if (demand < 60 && supply >= 45) return "monitor";
  return "deprioritize";
}

export type SkillsGapQuadrantPoint = {
  capability: string;
  supply: number;
  demand: number;
  supplyIndex: number;
  demandIndex: number;
  decision: ReadinessDecisionKey;
};

/**
 * Source rule, ported from the quadrant SQL: rank capabilities by market
 * demand and keep the top 8, index supply and demand against the maxima
 * within those 8, then display the top 5 by market demand. A capability
 * with no market demand is never ranked; pooled totals are never ranked.
 * A capability with unknown (withheld) supply has no point and no decision,
 * so it is left out before ranking: a zero would read as no supply. It is
 * counted in `unplotted`, so the page can say how many were left out.
 */
export function buildSkillsGapQuadrant(rows: ReadinessRow[]): {
  ranked: SkillsGapQuadrantPoint[];
  displayed: SkillsGapQuadrantPoint[];
  /** Capabilities with market demand but no supply data: not plotted, counted, never zero. */
  unplotted: number;
  /** Capabilities with a supply or demand count under five: never ranked, plotted or decided. */
  withheld: number;
} {
  const byCapability = new Map<string, { supply: number; demand: number; label: string }>();
  const noSupply = new Set<string>();
  const withheldKeys = new Set<string>();
  for (const row of rows) {
    if (row.values._pooled === true) continue;
    if (row.values.readiness_scope === "out_of_scope") continue;
    const key = String(row.values.capability_key ?? row.values.skill_name ?? "");
    if (!key || byCapability.has(key)) continue;
    const demand = readinessNumber(row, "market_demand");
    const supply = readinessNumber(row, "mapped_supply");
    if (demand === null || demand <= 0) continue;
    if (supply === null) {
      noSupply.add(key);
      continue;
    }
    // Fail closed: a withheld count takes the capability out of the ranking, so its
    // position and decision cannot be derived from it or from the maxima it would set.
    if (isWithheldCount(supply) || isWithheldCount(demand)) {
      withheldKeys.add(key);
      continue;
    }
    byCapability.set(key, {
      supply,
      demand,
      label: String(row.values.skill_name ?? key),
    });
  }
  const ranked = [...byCapability.values()]
    .sort((a, b) => b.demand - a.demand || b.supply - a.supply)
    .slice(0, 8);
  const maxSupply = Math.max(1, ...ranked.map((row) => row.supply));
  const maxDemand = Math.max(1, ...ranked.map((row) => row.demand));
  const points = ranked.map((row) => {
    const supplyIndex = Math.round((row.supply / maxSupply) * 100);
    const demandIndex = Math.round((row.demand / maxDemand) * 100);
    return {
      capability: row.label,
      supply: row.supply,
      demand: row.demand,
      supplyIndex,
      demandIndex,
      decision: decisionForQuadrant(demandIndex, supplyIndex),
    };
  });
  const unplotted = [...noSupply].filter((key) => !byCapability.has(key)).length;
  const withheld = [...withheldKeys].filter((key) => !byCapability.has(key)).length;
  return { ranked: points, displayed: points.slice(0, 5), unplotted, withheld };
}

// Readiness pillars + rule actions (source: lib/betty/readiness-pillars.ts,
// migration 130). The mapping, thresholds and overrides are data in
// betty_workforce.readiness_*; the rule outcome per capability comes from
// the readiness_rule_outcomes view.

export const READINESS_RULE_ACTIONS = [
  "Train",
  "Hire",
  "Borrow/Rent",
  "At risk", // i18n-exempt: source action identifier, translated by the readiness view.
  "On track", // i18n-exempt: source action identifier, translated by the readiness view.
  "Not assessed", // i18n-exempt: source action identifier, translated by the readiness view.
] as const;
export type ReadinessRuleAction = (typeof READINESS_RULE_ACTIONS)[number];

export type ReadinessPillarCapability = {
  capabilityKey: string;
  capability: string;
  readiness: number | null;
  /** Null when the source omits or withholds the value: shown as unavailable, never as a figure. */
  target: number | null;
  demand: number | null;
  mappedSupply: number | null;
  /** Null when the source omits the count, never a zero. */
  expertPlus: number | null;
  bench: number | null;
  action: ReadinessRuleAction;
  reason: string;
  overrideApplied: boolean;
};

export type ReadinessPillar = {
  key: string;
  label: string;
  description: string;
  displayCopy?: "unassigned";
  capabilities: ReadinessPillarCapability[];
  averageReadiness: number | null;
  measuredCount: number;
  actionCounts: Record<ReadinessRuleAction, number>;
  /** Per-skill drill-down is pending: it needs person_skills/skills rows, which the importer drops. */
  skills: null;
};

export type ReadinessPillars = {
  draft: boolean;
  pillars: ReadinessPillar[];
  actionCounts: Record<ReadinessRuleAction, number>;
  settings: { key: string; value: string; unit: string; group: string; description: string }[];
};

function emptyActionCounts(): Record<ReadinessRuleAction, number> {
  // i18n-exempt: source action identifiers, looked up through catalog labels in the view.
  return { Train: 0, Hire: 0, "Borrow/Rent": 0, "At risk": 0, "On track": 0, "Not assessed": 0 };
}

function toRuleAction(value: unknown): ReadinessRuleAction {
  return (READINESS_RULE_ACTIONS as readonly string[]).includes(String(value))
    ? (value as ReadinessRuleAction)
    : "Not assessed"; // i18n-exempt: source action identifier, translated by the readiness view.
}

function nullablePillarNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Plain mean over measured capabilities, rounded — same as the source. */
function measuredMean(scores: (number | null)[]): { mean: number | null; measured: number } {
  const measured = scores.filter((score): score is number => score !== null);
  if (!measured.length) return { mean: null, measured: 0 };
  return {
    mean: Math.round(measured.reduce((total, score) => total + score, 0) / measured.length),
    measured: measured.length,
  };
}

/**
 * Shapes readiness_rule_outcomes / readiness_pillars / readiness_rule_settings
 * rows into the six-pillar view. Returns null when there are no outcomes:
 * the panel then renders as pending, never as an empty verdict.
 */
export function buildReadinessPillars(inputs: {
  outcomeRows: BettyRow[];
  pillarRows: BettyRow[];
  settingRows: BettyRow[];
  draftRowCount: number;
  /** Per-skill drill-down rows — always empty in BettyOS (see ReadinessPillar.skills). */
  skillRows: BettyRow[];
}): ReadinessPillars | null {
  if (!inputs.outcomeRows.length) return null;
  const byPillar = new Map<string, ReadinessPillarCapability[]>();
  for (const row of inputs.outcomeRows) {
    const demand = nullablePillarNumber(row.market_demand);
    const mappedSupply = nullablePillarNumber(row.mapped_supply);
    // Fail closed: a withheld operand withholds the score, the target, the action and the reason
    // derived from it, so none of them can be read back to the counts.
    const withheld = isWithheldOperandRow(demand, mappedSupply);
    const capability: ReadinessPillarCapability = {
      capabilityKey: String(row.capability_key),
      capability: String(row.capability_name ?? row.capability_key),
      readiness: withheld ? null : nullablePillarNumber(row.readiness_score),
      target: withheld ? null : nullablePillarNumber(row.target_readiness_score),
      demand,
      mappedSupply,
      expertPlus: nullablePillarNumber(row.expert_plus),
      bench: nullablePillarNumber(row.bench),
      action: toRuleAction(withheld ? null : row.action),
      reason: withheld ? "" : String(row.reason ?? ""),
      overrideApplied: Boolean(row.override_applied),
    };
    const pillarKey = String(row.pillar_key || "unassigned");
    byPillar.set(pillarKey, [...(byPillar.get(pillarKey) ?? []), capability]);
  }
  // Skill drill-down rows cannot be sourced (person_skills/skills are dropped
  // by the importer), so pillars always carry skills: null. The source only
  // drills into the "client" pillar; nothing is lost for the other five.
  void inputs.skillRows;

  const defined = inputs.pillarRows
    .map((row) => ({
      key: String(row.pillar_key),
      label: String(row.label),
      description: String(row.description ?? ""),
      sort: Number(row.sort_order ?? 0),
      displayCopy: undefined as "unassigned" | undefined,
    }))
    .sort((a, b) => a.sort - b.sort);
  const slots = [...defined];
  if (byPillar.has("unassigned")) {
    slots.push({
      key: "unassigned",
      label: "",
      description: "",
      displayCopy: "unassigned",
      sort: Number.MAX_SAFE_INTEGER,
    });
  }
  // A capability pointing at a pillar key that is not defined is never dropped.
  for (const key of byPillar.keys()) {
    if (!slots.some((slot) => slot.key === key)) {
      slots.push({
        key,
        label: key,
        description: "",
        displayCopy: undefined,
        sort: Number.MAX_SAFE_INTEGER,
      });
    }
  }

  const totals = emptyActionCounts();
  const pillars: ReadinessPillar[] = slots.map((slot) => {
    const capabilities = [...(byPillar.get(slot.key) ?? [])].sort(
      (left, right) =>
        (left.readiness ?? 101) - (right.readiness ?? 101) ||
        left.capability.localeCompare(right.capability),
    );
    const counts = emptyActionCounts();
    // Totals and the header average count fully visible rows only, so they cannot be differenced
    // against the rows: a withheld row contributes nothing.
    const visible = capabilities.filter(
      (cap) => !isWithheldOperandRow(cap.demand, cap.mappedSupply),
    );
    for (const capability of visible) {
      counts[capability.action] += 1;
      totals[capability.action] += 1;
    }
    const { mean, measured } = measuredMean(visible.map((cap) => cap.readiness));
    return {
      key: slot.key,
      label: slot.label,
      description: slot.description,
      ...(slot.displayCopy ? { displayCopy: slot.displayCopy } : {}),
      capabilities,
      averageReadiness: mean,
      measuredCount: measured,
      actionCounts: counts,
      skills: null,
    };
  });

  return {
    draft: inputs.draftRowCount > 0 || inputs.outcomeRows.some((row) => Boolean(row.is_draft)),
    pillars,
    actionCounts: totals,
    settings: inputs.settingRows.map((row) => ({
      key: String(row.setting_key),
      value: String(row.setting_value ?? ""),
      unit: String(row.unit ?? ""),
      group: String(row.rule_group ?? ""),
      description: String(row.description ?? ""),
    })),
  };
}

/** A complete slice read within Tables' paging bound; never chart a truncated slice. */
async function readBettySlice(
  sourceName: string,
  columns: string[],
  filters: { column: string; op: "eq"; value: string }[],
): Promise<BettyRow[]> {
  const rows: BettyRow[] = [];
  for (let skip = 0; skip <= 10_000; skip += 100) {
    const page = await readBettyRows(sourceName, { columns, filters, limit: 100, skip });
    rows.push(...page);
    if (page.length < 100) return rows;
  }
  // i18n-exempt: diagnostic exception, displayed through the translated load error.
  throw new BettyTableError(`Readiness aggregate exceeds Tables paging bound: ${sourceName}`);
}

function isMissingTable(error: unknown): boolean {
  return (
    error instanceof BettyTableError &&
    /is not in AgenticOS Tables|has no column/.test(error.message)
  );
}

/**
 * Pillar rule actions for a country scope. Returns null when the pillar
 * tables have not been imported yet, or when the scope has no sector rows:
 * the panel renders as pending, never as a fabricated verdict. Sector
 * scopes have no pillar rows in the source either.
 */
export async function fetchBettyReadinessPillars(
  scope: BettyScope,
): Promise<ReadinessPillars | null> {
  if (scope.sector !== "all") return null;
  try {
    const [outcomeRows, pillarRows, settingRows, mappingDrafts, overrideDrafts, settingDrafts] =
      await Promise.all([
        readBettySlice(
          "readiness_rule_outcomes",
          [
            "country_code",
            "capability_key",
            "capability_name",
            "pillar_key",
            "readiness_score",
            "target_readiness_score",
            "market_demand",
            "mapped_supply",
            "expert_plus",
            "bench",
            "action",
            "rule_key",
            "reason",
            "override_applied",
            "is_draft",
          ],
          [{ column: "country_code", op: "eq", value: scope.country }],
        ),
        readBettySlice(
          "readiness_pillars",
          ["pillar_key", "label", "description", "sort_order"],
          [],
        ),
        readBettySlice(
          "readiness_rule_settings",
          ["setting_key", "setting_value", "unit", "rule_group", "description"],
          [],
        ),
        readBettySlice(
          "readiness_capability_pillar",
          ["capability_key", "review_status"],
          [{ column: "review_status", op: "eq", value: "draft" }],
        ),
        readBettySlice(
          "readiness_capability_rule_overrides",
          ["override_id", "review_status"],
          [{ column: "review_status", op: "eq", value: "draft" }],
        ),
        readBettySlice(
          "readiness_rule_settings",
          ["setting_key", "review_status"],
          [{ column: "review_status", op: "eq", value: "draft" }],
        ),
      ]);
    return buildReadinessPillars({
      outcomeRows,
      pillarRows,
      settingRows,
      draftRowCount: mappingDrafts.length + overrideDrafts.length + settingDrafts.length,
      skillRows: [],
    });
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

// Exploration gallery (source: M3WorkbookExploration + m3-readiness-helpers)

export type ExplorationChartRow = { label: string; value: number; fallbackIndex?: number };
export type ExplorationChart = {
  id: string;
  title: string;
  fallbackTitleIndex?: number;
  description: string;
  percentOnly: boolean;
  rows: ExplorationChartRow[];
};
export type ExplorationGroup = {
  id: string;
  title: string;
  description: string;
  /** Where the group's rows come from. */
  badge: string;
  charts: ExplorationChart[];
};

/** Chart titles the source removes from the exploration gallery. */
const EXPLORATION_REMOVED_TITLES = new Set([
  "date field coverage",
  "field density distribution",
  "highest distinct-value fields",
  "record volume by sheet",
]);

function diagnosticCell(row: Record<string, unknown>, fields: string[]): unknown {
  for (const field of fields) {
    if (row[field] !== undefined) return row[field];
  }
  return undefined;
}

/** Source diagnosticChartRows: label + first available value field, top 10, values > 0 only. */
export function diagnosticChartRows(chart: { rows?: unknown }): ExplorationChartRow[] {
  const raw = Array.isArray(chart.rows) ? chart.rows : [];
  return (raw as Record<string, unknown>[])
    .slice(0, 10)
    .map((row, index) => {
      const labelValue = diagnosticCell(row, [
        "label",
        "field",
        "name",
        "category",
        "segment",
        "country",
        "bucket",
        "metric",
      ]);
      const label =
        (typeof labelValue === "string" && labelValue.trim()) ||
        [row.x, row.y].filter(Boolean).join(" / ");
      const value = Number(
        diagnosticCell(row, [
          "value",
          "percent",
          "share",
          "count",
          "headcount",
          "populatedRows",
          "populatedCount",
          "distinctValues",
          "distinctCount",
          "missingRows",
          "total",
          "fte",
        ]) ?? 0,
      );
      return { label, value, ...(label ? {} : { fallbackIndex: index + 1 }) };
    })
    .filter((row) => Number.isFinite(row.value) && row.value > 0);
}

/** Percent only when every row carries a percent/share and no other value field. */
function chartIsPercentOnly(rows: Record<string, unknown>[]): boolean {
  return (
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.value == null &&
        row.count == null &&
        row.headcount == null &&
        row.total == null &&
        row.fte == null &&
        (row.percent != null || row.share != null),
    )
  );
}

/**
 * Visible exploration groups from a workbook-diagnostics payload. The source
 * splits skills and learning exploration into two payloads; BettyOS imports
 * one country payload, so the gallery is unified — see betty-docs/port-notes-b.md.
 */
export function buildReadinessExploration(payload: unknown): ExplorationGroup[] {
  const parsed = z
    .object({ chartGroups: z.array(z.record(z.string(), z.unknown())).default([]) })
    .safeParse(payload);
  if (!parsed.success) return [];
  return parsed.data.chartGroups.flatMap((group, groupIndex) => {
    const charts = Array.isArray(group.charts) ? group.charts : [];
    const visible: ExplorationChart[] = charts.flatMap((chart, chartIndex) => {
      const item = chart as Record<string, unknown>;
      const titleValue = item.title ?? item.id;
      const title = titleValue == null ? "" : String(titleValue);
      if (EXPLORATION_REMOVED_TITLES.has(title.trim().toLowerCase())) return [];
      const rows = diagnosticChartRows({ rows: item.rows });
      if (!rows.length) return [];
      return [
        {
          id: String(item.id ?? titleValue ?? `chart-${chartIndex + 1}`),
          title,
          ...(titleValue == null ? { fallbackTitleIndex: chartIndex + 1 } : {}),
          description: String(item.description ?? ""),
          percentOnly: chartIsPercentOnly(
            (Array.isArray(item.rows) ? item.rows : []) as Record<string, unknown>[],
          ),
          rows,
        },
      ];
    });
    if (!visible.length) return [];
    return [
      {
        id: String(group.id ?? group.title ?? `group-${groupIndex}`),
        title: String(group.title ?? ""),
        description: String(group.description ?? ""),
        badge: String(group.badge ?? ""),
        charts: visible,
      },
    ];
  });
}

/**
 * The latest employee-headcount diagnostics payload for a country. Returns
 * [] when no payload exists: the exploration tab is then not offered, as in
 * the source. Sector scopes have no diagnostics payload.
 */
export async function fetchBettyReadinessExploration(
  scope: BettyScope,
): Promise<ExplorationGroup[]> {
  if (scope.sector !== "all") return [];
  try {
    const [diagnostics, sources] = await Promise.all([
      readBettySlice("headcount_workbook_diagnostics", ["source_file_id", "scope", "payload"], []),
      readBettySlice(
        "source_files",
        ["source_file_id", "source_family", "snapshot_date", "ingested_at"],
        [{ column: "source_family", op: "eq", value: "employee_headcount" }],
      ),
    ]);
    const available = new Set(diagnostics.map((row) => String(row.source_file_id ?? "")));
    const latest = sources
      .filter((row) => available.has(String(row.source_file_id ?? "")))
      .sort(
        (a, b) =>
          String(b.snapshot_date ?? "").localeCompare(String(a.snapshot_date ?? "")) ||
          String(b.ingested_at ?? "").localeCompare(String(a.ingested_at ?? "")),
      )[0];
    const selected = diagnostics.find(
      (row) => row.source_file_id === latest?.source_file_id && row.scope === scope.country,
    );
    if (!selected?.payload) return [];
    const payload =
      typeof selected.payload === "string" ? JSON.parse(selected.payload) : selected.payload;
    return buildReadinessExploration(payload);
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}
