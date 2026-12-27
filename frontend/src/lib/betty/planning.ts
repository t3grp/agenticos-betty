import { latestLandscapeSnapshot } from "./landscape";
import { isReleasedBettyTable, PeopleDisclosureError } from "./people-disclosure";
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
const SOURCE_SLICES: string[] = [...PLANNING_SLICES, "__scope__"];

export function buildPlanningData(rows: BettyRow[], country: string): PlanningData {
  const scoped = rows.filter(
    (row) =>
      row.country_code === country &&
      row.sector_scope === "all" &&
      SOURCE_SLICES.includes(String(row.slice_key)),
  );
  const markers = scoped.filter(
    (row) => row.slice_key === "__scope__" && row.scope_marker === true,
  );
  const snapshot = markers.length === 1 ? markers[0]?.snapshot_at : null;
  if (typeof snapshot !== "string" || !snapshot) return emptyPlanning();
  const current = scoped.filter(
    (row) => row.snapshot_at === snapshot && row.slice_key !== "__scope__",
  );
  const data = buildMarketData(current, country);
  const { atpKpisV2, leversV2, ...otherSlices } = data.slices;
  data.slices = otherSlices;
  if (atpKpisV2) data.slices.atpKpis = atpKpisV2;
  if (leversV2) data.slices.levers = leversV2;
  if (!planningAllocation(data)) {
    delete data.slices.levers;
    if (atpKpisV2)
      data.slices.atpKpis = atpKpisV2.filter((row) => row.values.metric !== JOINERS);
  }
  return { ...data, skills: emptyReadiness(), demand: emptyMarket() };
}

/** Releasing one table must not break a page that also reads withheld ones: those stay empty. */
const emptyIfWithheld =
  <T>(empty: () => T) =>
  (error: unknown): T => {
    if (error instanceof PeopleDisclosureError) return empty();
    throw error;
  };

/**
 * Existing aggregate producers supply skills and DDSS; raw facts are never read by the browser.
 * While the planning aggregate is withheld this asks for nothing, so Scenario planning shows its
 * panels without figures, as betty-next does.
 */
export async function fetchBettyPlanning(
  moduleId: PlanningModule,
  scope: BettyScope,
): Promise<PlanningData> {
  if (scope.sector !== "all" || !isReleasedBettyTable("agg_planning_native"))
    return emptyPlanning();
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
      fetchBettyReadiness(scope).catch(emptyIfWithheld(emptyReadiness)),
      fetchBettyMarket("ddss-sea", scope),
    ]);
  }
  if (
    moduleId === "scenario" &&
    scope.country === "SG" &&
    isReleasedBettyTable("agg_sg_landscape_career")
  ) {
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
  if (fields !== undefined && (!Array.isArray(fields) || fields.length > 0)) return null;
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
    const matches = rows.filter((item) => String(item.values.label).toLowerCase() === lever);
    if (matches.length !== 1 || matches[0]!.values.unit !== "percent") return null;
    const share = releasedNumber(matches[0]!, "value");
    if (share === null || share < 1 || share > 100) return null;
    mix[lever] = share;
  }
  if (Object.values(mix).reduce((sum, share) => sum + share, 0) !== 100) return null;

  const smallest = Math.min(...Object.values(mix));
  const floor = Math.ceil(500 / smallest);
  const ceiling = Math.min(Math.round(target * 1.25), ending - 5);
  if (target < floor || ceiling < target) return null;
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

/** No invented starting mix: every lever and its linked count must be releasable together. */
export function planningMix(data: MarketData): LeverMix | null {
  return planningAllocation(data)?.mix ?? null;
}

/** How far rounded shares may add up from 100 and still be the whole mix. */
const MIX_TOLERANCE = 0.5;

export function isWholeMix(mix: LeverMix): boolean {
  return Math.abs(LEVERS.reduce((sum, key) => sum + mix[key], 0) - 100) <= MIX_TOLERANCE;
}

/** Source M5 allocation uses largest remainders, with source order resolving ties. */
export function allocateJoiners(mix: LeverMix, joiners: number): MarketRow[] {
  if (!Number.isSafeInteger(joiners) || joiners < 25 || joiners > MAX_COUNT) return [];
  if (LEVERS.some((key) => !Number.isInteger(mix[key]) || mix[key] < 1 || mix[key] > 100))
    return [];
  if (LEVERS.reduce((sum, key) => sum + mix[key], 0) !== 100) return [];
  const products = LEVERS.map((key) => mix[key] * joiners);
  const values = products.map((product) => Math.floor(product / 100));
  if (values.some((value) => value < 5)) return [];
  const remainder = joiners - values.reduce((sum, value) => sum + value, 0);
  const order = products
    .map((product, index) => ({ index, remainder: product % 100 }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order.slice(0, remainder)) values[index] = values[index]! + 1;
  return LEVERS.map((label, index) => ({
    key: label,
    withheld: false,
    values: { label, count: values[index]!, unit: "count" },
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
