import { latestLandscapeSnapshot } from "./landscape";
import type { BettyScope } from "./scope";
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
import {
  buildMarketData,
  emptyMarket,
  fetchBettyMarket,
  marketNumber,
  type MarketData,
  type MarketRow,
} from "./market";
import { emptyReadiness, fetchBettyReadiness, type ReadinessData } from "./readiness";
import type { ScenarioAssumptions } from "./planning-simulator";

export type PlanningModule = "automation" | "scenario" | "jtbd";
export type PlanningData = MarketData & { skills: ReadinessData; demand: MarketData };
export const emptyPlanning = (): PlanningData => ({
  ...emptyMarket(),
  skills: emptyReadiness(),
  demand: emptyMarket(),
});
export const PLANNING_SLICES = [
  "currentPyramid",
  "atpKpis",
  "atpRates",
  "partnerFte",
  "partnerAttrition",
  "levers",
  "themeMap",
  "pipelineThemes",
] as const;

export function buildPlanningData(rows: BettyRow[], country: string): PlanningData {
  const data = buildMarketData(rows, country);
  data.slices = Object.fromEntries(
    Object.entries(data.slices).filter(([key]) =>
      (PLANNING_SLICES as readonly string[]).includes(key),
    ),
  );
  return { ...data, skills: emptyReadiness(), demand: emptyMarket() };
}

/** Existing aggregate producers supply skills and DDSS; raw facts are never read by the browser. */
export async function fetchBettyPlanning(
  moduleId: PlanningModule,
  scope: BettyScope,
): Promise<PlanningData> {
  if (scope.sector !== "all") return emptyPlanning();
  const rows: BettyRow[] = [];
  let complete = false;
  for (let skip = 0; skip < 2000; skip += 100) {
    const page = await readBettyRows("agg_planning_native", {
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
      filters: [
        { column: "country_code", op: "eq", value: scope.country },
        { column: "sector_scope", op: "eq", value: "all" },
      ],
      limit: 100,
      skip,
    });
    rows.push(...page);
    if (page.length < 100) {
      complete = true;
      break;
    }
  }
  // i18n-exempt: internal diagnostic, rendered through the translated query error.
  if (!complete) throw new BettyTableError("Planning aggregate exceeds Tables paging bound");
  const data = buildPlanningData(rows, scope.country);
  if (moduleId === "scenario") {
    [data.skills, data.demand] = await Promise.all([
      fetchBettyReadiness(scope),
      fetchBettyMarket("ddss-sea", scope),
    ]);
  }
  if (moduleId === "scenario" && scope.country === "SG") {
    const career: BettyRow[] = [];
    for (let skip = 0; skip < 2000; skip += 100) {
      const page = await readBettyRows("agg_sg_landscape_career", {
        columns: [
          "country_code",
          "sector_scope",
          "metric",
          "label",
          "current_count",
          "sort_order",
          "pooled",
          "withheld",
          "snapshot_at",
          "scope_marker",
        ],
        filters: [
          { column: "country_code", op: "eq", value: "SG" },
          { column: "sector_scope", op: "eq", value: "all" },
          { column: "metric", op: "in", value: ["career", "__scope__"] },
        ],
        limit: 100,
        skip,
      });
      career.push(...page);
      if (page.length < 100) break;
      // i18n-exempt: internal size-limit diagnostic.
      if (skip === 1900)
        // i18n-exempt: Internal diagnostic rendered through the translated query error.
        throw new BettyTableError("Current career aggregate exceeds Tables paging bound");
    }
    data.slices.currentPyramid = latestLandscapeSnapshot(career)
      .filter((row) => row.metric === "career")
      .map((row) => ({
        key: String(row.label),
        withheld: row.withheld === true,
        values: {
          label: String(row.label),
          count: row.current_count,
          unit: "count",
          _pooled: row.pooled,
        },
      }));
  }
  return data;
}

export const LEVERS = ["build", "buy", "borrow", "rent", "bot"] as const;
export type Lever = (typeof LEVERS)[number];
export type LeverMix = Record<Lever, number>;
export const SCENARIO_PRESETS: Record<string, LeverMix> = {
  balanced: { build: 30, buy: 30, borrow: 15, rent: 10, bot: 15 },
  buildLed: { build: 52, buy: 16, borrow: 8, rent: 6, bot: 18 },
  speed: { build: 10, buy: 34, borrow: 30, rent: 20, bot: 6 },
  cost: { build: 46, buy: 10, borrow: 6, rent: 6, bot: 32 },
};

/** Frozen cockpit arithmetic: preserve the changed share and rebalance all other shares to 100. */
export function rebalanceScenarioLevers(mix: LeverMix, changed: Lever, raw: number): LeverMix {
  const value = Math.max(0, Math.min(100, Math.round(raw)));
  const others = LEVERS.filter((key) => key !== changed);
  const total = others.reduce((sum, key) => sum + mix[key], 0);
  const next = { ...mix, [changed]: value };
  for (const key of others)
    next[key] = Math.round(
      total > 0 ? ((100 - value) * mix[key]) / total : (100 - value) / others.length,
    );
  let drift = 100 - LEVERS.reduce((sum, key) => sum + next[key], 0);
  while (drift < 0) {
    const key = others.reduce((lead, key) => (next[key] > next[lead] ? key : lead));
    const adjustment = Math.min(next[key], -drift);
    next[key] -= adjustment;
    drift += adjustment;
  }
  if (drift > 0) {
    const key = others.reduce((lead, key) => (next[key] > next[lead] ? key : lead));
    next[key] += drift;
  }
  return next;
}

/** No invented starting mix: every lever must have an imported share. */
export function planningMix(data: MarketData): LeverMix | null {
  const mix = {} as LeverMix;
  for (const lever of LEVERS) {
    const row = data.slices.levers?.find((row) => String(row.values.label).toLowerCase() === lever);
    const value = row ? marketNumber(row, "value") : null;
    if (value === null || value < 0 || value > 100) return null;
    mix[lever] = value;
  }
  return LEVERS.reduce((sum, key) => sum + mix[key], 0) > 0 ? mix : null;
}

/** Source M5 allocation uses largest remainders, with source order resolving ties. */
export function allocateJoiners(mix: LeverMix, joiners: number): MarketRow[] {
  const exact = LEVERS.map((key) => (mix[key] * joiners) / 100);
  const values = exact.map((value) => Math.floor(value + 1e-9));
  const remainder =
    Math.round(exact.reduce((sum, value) => sum + value, 0)) -
    values.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - values[index]! }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < remainder; i++) {
    const index = order[i % order.length]!.index;
    values[index] = values[index]! + 1;
  }
  return privateEstimates(
    LEVERS.map((label, index) => ({
      key: label,
      withheld: false,
      values: { label, count: values[index]!, unit: "count" },
    })),
  );
}

/** Model estimates use the same small-cell policy as imported counts. */
export function privateEstimates(rows: MarketRow[]): MarketRow[] {
  const small = rows.filter((row) => {
    const count = marketNumber(row, "count");
    return count !== null && count >= 0 && count < 5;
  });
  if (!small.length) return rows;
  const pool = small.reduce((sum, row) => sum + marketNumber(row, "count")!, 0);
  const visible = rows.filter((row) => !small.includes(row));
  const secondary =
    pool < 5
      ? [...visible]
          .filter((row) => marketNumber(row, "count")! >= 5)
          .sort((a, b) => marketNumber(a, "count")! - marketNumber(b, "count")!)[0]
      : null;
  return [
    ...visible.map((row) =>
      row === secondary
        ? {
            ...row,
            withheld: true,
            values: { ...row.values, count: null, _withheld_fields: ["count"] },
          }
        : row,
    ),
    {
      key: "__pooled__",
      withheld: pool < 5,
      values: {
        // i18n-exempt: Aggregate bucket data key; the visible label uses the catalog.
        label: "Other (<5 each)",
        _pooled: true,
        unit: "count",
        count: pool >= 5 ? pool : null,
        _withheld_fields: pool < 5 ? ["count"] : [],
      },
    },
  ];
}

export function planningMetric(row: MarketRow): string | null {
  const unit = String(row.values.unit);
  const value = marketNumber(row, unit === "count" ? "count" : "value", unit === "count");
  if (value === null || (unit === "count" && value < 5)) return null;
  if (unit === "weeks")
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
  if (unit === "ratio" || unit === "percent")
    return `${(unit === "ratio" ? value * 100 : value).toFixed(1)}%`;
  if (unit === "currency")
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 0,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

export type LeverOwnerState = {
  lever: Lever;
  /** No imported aggregate names a lever owner; assignment needs the planning API. */
  owner: null;
  status: "pending";
  /** Whether the lever mix itself is imported (owners stay pending either way). */
  mixKnown: boolean;
};

/** Lever-owner workflow state: every lever is owner-pending until a planning API supplies owners. */
export function leverOwnerWorkflow(data: MarketData): LeverOwnerState[] {
  const mixKnown = (data.slices.levers ?? []).length > 0;
  return LEVERS.map((lever) => ({ lever, owner: null, status: "pending" as const, mixKnown }));
}

export type JtbdCountrySection = { country: string; themes: MarketRow[] };

/**
 * JTBD per-country sections, grouped from theme rows that carry a country.
 * The importer stamps each row with the page country, so a one-country
 * result is the normal case today — cross-country sections are pending until
 * a country-scoped M7 aggregate covering more than the page country exists.
 * Rows without a country code are not assigned.
 */
export function jtbdCountrySections(data: PlanningData): JtbdCountrySection[] {
  const byCountry = new Map<string, MarketRow[]>();
  for (const row of data.slices.themeMap ?? []) {
    const country = typeof row.values.country_code === "string" ? row.values.country_code : "";
    if (!country) continue;
    const themes = byCountry.get(country) ?? [];
    themes.push(row);
    byCountry.set(country, themes);
  }
  return [...byCountry.entries()]
    .map(([country, themes]) => ({ country, themes }))
    .sort((a, b) => a.country.localeCompare(b.country));
}

export type ScenarioDraft = {
  id: string;
  name: string;
  savedAt: string;
  /** Aggregate snapshot the draft was saved against; null when none was imported. */
  snapshot: string | null;
  country: string;
  mix: LeverMix | null;
  joiners: number | null;
  assumptions: ScenarioAssumptions;
};

/** Browser-local drafts only: there is no planning API to persist a scenario server-side. */
export function createScenarioDraft(input: {
  name: string;
  country: string;
  snapshot: string | null;
  mix: LeverMix | null;
  joiners: number | null;
  assumptions: ScenarioAssumptions;
}): ScenarioDraft {
  return {
    ...input,
    id: `draft-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`,
    savedAt: new Date().toISOString(),
  };
}

/** A draft conflicts when the imported snapshot has moved since it was saved. */
export function detectDraftConflict(draft: ScenarioDraft, currentSnapshot: string | null): boolean {
  return draft.snapshot !== null && currentSnapshot !== null && draft.snapshot !== currentSnapshot;
}

/**
 * Conflict recovery: "latest" discards the draft (returns null); "mine" keeps
 * the draft's inputs and rebases its snapshot marker onto the current data.
 * Neither choice writes anywhere — recovery is local-only until the planning API exists.
 */
export function resolveDraftConflict(
  draft: ScenarioDraft,
  choice: "mine" | "latest",
  currentSnapshot: string | null,
): ScenarioDraft | null {
  return choice === "latest" ? null : { ...draft, snapshot: currentSnapshot };
}
