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
  "atpKpisV2",
  "atpRates",
  "partnerFte",
  "partnerAttrition",
  "leversV2",
  "themeMap",
  "pipelineThemes",
] as const;

// Keyed refreshes retain superseded rows. Exclude legacy payloads in Tables,
// before they reach the browser, and again before parsing a cached response.
const SOURCE_SLICES: string[] = [...PLANNING_SLICES, "__scope__"];

export function buildPlanningData(rows: BettyRow[], country: string): PlanningData {
  const data = buildMarketData(
    rows.filter(
      (row) => row.sector_scope === "all" && SOURCE_SLICES.includes(String(row.slice_key)),
    ),
    country,
  );
  const { leversV2, atpKpisV2, ...other } = data.slices;
  data.slices = other;
  if (atpKpisV2) data.slices.atpKpis = atpKpisV2;
  if (leversV2) data.slices.levers = leversV2;
  // The generic Scenario split table must never see a partial mix either.
  if (!planningAllocation(data)) {
    delete data.slices.levers;
    if (atpKpisV2)
      data.slices.atpKpis = atpKpisV2.filter((row) => row.values.metric !== JOINERS);
  }
  return { ...data, skills: emptyReadiness(), demand: emptyMarket() };
}

/** Existing aggregate producers supply skills and DDSS; raw facts are never read by the browser. */
export async function fetchBettyPlanning(
  moduleId: PlanningModule,
  scope: BettyScope,
): Promise<PlanningData> {
  if (scope.sector !== "all") return emptyPlanning();
  // The marker is upserted on every import, even when the plan is withdrawn.
  // Pin the payload query to it so prior, once-safe V2 rows stay on the server.
  const scopeFilters = [
    { column: "country_code", op: "eq" as const, value: scope.country },
    { column: "sector_scope", op: "eq" as const, value: "all" },
  ];
  const markers = await readBettyRows("agg_planning_native", {
    columns: ["snapshot_at"],
    filters: [...scopeFilters, { column: "slice_key", op: "eq", value: "__scope__" }],
    limit: 2,
  });
  const snapshot = markers[0]?.snapshot_at;
  if (markers.length !== 1 || typeof snapshot !== "string" || !snapshot) return emptyPlanning();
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
        ...scopeFilters,
        { column: "snapshot_at", op: "eq", value: snapshot },
        { column: "slice_key", op: "in", value: SOURCE_SLICES },
      ],
      limit: 100,
      skip,
    });
    rows.push(...page.filter((row) => row.snapshot_at === snapshot));
    if (page.length < 100) {
      complete = true;
      break;
    }
  }
  // i18n-exempt: internal diagnostic, rendered through the translated query error.
  if (!complete) throw new BettyTableError("Planning aggregate exceeds Tables paging bound");
  if (!rows.some((row) => row.scope_marker === true && row.slice_key === "__scope__"))
    return emptyPlanning();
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

// i18n-exempt: Imported ATP metric key.
const JOINERS = "Total Joiners";
const MAX_COUNT = Math.floor(Number.MAX_SAFE_INTEGER / 100);

function releasedNumber(row: MarketRow, field: string): number | null {
  const fields = row.values._withheld_fields;
  const value = row.values[field];
  if (row.withheld || row.values._pooled === true) return null;
  if (fields !== undefined && (!Array.isArray(fields) || fields.length)) return null;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

export function planningCount(data: MarketData, metric: string): number | null {
  const rows = (data.slices.atpKpis ?? []).filter(
    (row) => row.values.metric === metric && row.values.period === "FY27",
  );
  if (rows.length !== 1 || rows[0]!.values.unit !== "count") return null;
  const count = releasedNumber(rows[0]!, "count");
  return count !== null && count >= 5 && count <= MAX_COUNT ? count : null;
}

export type JoinerRange = { min: number; max: number; step: number };

/** One release decision for the imported split, controls and all allocation views. */
export function planningAllocation(data: MarketData, requested: number | null = null) {
  const target = planningCount(data, JOINERS);
  // i18n-exempt: Imported ATP metric key.
  const ending = planningCount(data, "Ending FTE");
  const rows = data.slices.levers ?? [];
  if (target === null || ending === null || ending - target < 5 || rows.length !== LEVERS.length)
    return null;
  const mix = {} as LeverMix;
  for (const lever of LEVERS) {
    const row = rows.find((item) => String(item.values.label).toLowerCase() === lever);
    if (!row || row.values.unit !== "percent") return null;
    const share = releasedNumber(row, "value");
    if (share === null || share < 1 || share > 100) return null;
    mix[lever] = share;
  }
  const shares = Object.values(mix);
  if (shares.reduce((sum, share) => sum + share, 0) !== 100) return null;

  // Anchor to the real target. Every floor is >=5. Adjacent positions differ
  // by >=6 before rounding, hence >=5 even from a rounded-up to a rounded-down
  // cell. Any sum of levers (including a complement) inherits that bound.
  const smallest = Math.min(...shares);
  const floor = Math.ceil(500 / smallest);
  const ceiling = Math.min(Math.round(target * 1.25), ending - 5);
  if (target < floor) return null;
  const step = Math.ceil(600 / smallest);
  const min = target - Math.floor((target - floor) / step) * step;
  const max = target + Math.floor((ceiling - target) / step) * step;
  const joiners = requested ?? target;
  if (!Number.isSafeInteger(joiners) || joiners < min || joiners > max || (joiners - min) % step)
    return null;
  const allocations = allocateJoiners(mix, joiners);
  if (allocations.length !== LEVERS.length) return null;
  return { mix, joiners, target, ending, allocations, range: { min, max, step } };
}

export function planningMix(data: MarketData): LeverMix | null {
  return planningAllocation(data)?.mix ?? null;
}

/** Largest remainders in source order. Never pool while exact shares are visible. */
export function allocateJoiners(mix: LeverMix, joiners: number): MarketRow[] {
  if (!Number.isSafeInteger(joiners) || joiners < 25 || joiners > MAX_COUNT) return [];
  if (LEVERS.some((key) => !Number.isInteger(mix[key]) || mix[key] < 1 || mix[key] > 100))
    return [];
  if (LEVERS.reduce((sum, key) => sum + mix[key], 0) !== 100) return [];
  const products = LEVERS.map((key) => mix[key] * joiners);
  const counts = products.map((product) => Math.floor(product / 100));
  if (counts.some((count) => count < 5)) return [];
  const remainder = joiners - counts.reduce((sum, count) => sum + count, 0);
  const order = products
    .map((product, index) => ({ index, remainder: product % 100 }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order.slice(0, remainder)) counts[index] = counts[index]! + 1;
  return LEVERS.map((label, index) => ({
    key: label,
    withheld: false,
    values: { label, count: counts[index]!, unit: "count" },
  }));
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
  const mixKnown = planningAllocation(data) !== null;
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
