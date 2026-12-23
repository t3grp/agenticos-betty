/** Shapes the imported planning slices for the charts and figure strips. No figure is created here. */
import { marketNumber, type MarketRow } from "./market";
import {
  allocateJoiners,
  isWholeMix,
  LEVERS,
  planningMix,
  type Lever,
  type LeverMix,
  type PlanningData,
} from "./planning";
import { readinessNumber } from "./readiness";

const PERIODS = ["FY25", "FY26", "FY27"] as const;

export type PlanningFigure = { value: number | null; withheld: boolean };
export type SeriesRow<Key extends string> = {
  label: string;
  pooled: boolean;
  values: Record<Key, PlanningFigure>;
};
export type PartnerYears = SeriesRow<(typeof PERIODS)[number]> & { change: number | null };

const isPooled = (row: MarketRow) => row.values._pooled === true;
const missing = (): PlanningFigure => ({ value: null, withheld: false });

function figure(row: MarketRow | undefined, field = "count"): PlanningFigure {
  if (!row) return missing();
  const value = marketNumber(row, field, field === "count");
  const fields = row.values._withheld_fields;
  return {
    value,
    withheld: value === null && (row.withheld || (Array.isArray(fields) && fields.includes(field))),
  };
}

const last = (value: number | null) => value ?? Number.NEGATIVE_INFINITY;
const descending = (a: number | null, b: number | null) =>
  last(a) === last(b) ? 0 : last(b) - last(a);

function bySeries<Key extends string>(
  rows: MarketRow[],
  keys: readonly Key[],
  keyOf: (row: MarketRow) => Key | undefined,
  read: (row: MarketRow) => PlanningFigure,
): SeriesRow<Key>[] {
  const groups = new Map<string, SeriesRow<Key>>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const label = String(row.values.label);
    const group = groups.get(label) ?? {
      label,
      pooled: false,
      values: Object.fromEntries(keys.map((item) => [item, missing()])) as Record<
        Key,
        PlanningFigure
      >,
    };
    group.pooled ||= isPooled(row);
    group.values[key] = read(row);
    groups.set(label, group);
  }
  return [...groups.values()];
}

/** One row per partner with its three years, largest FY27 first and the pooled remainder last. */
export function partnerYears(rows: MarketRow[]): PartnerYears[] {
  return bySeries(
    rows,
    PERIODS,
    (row) => PERIODS.find((period) => period === row.values.period),
    (row) => figure(row),
  )
    .map((row) => {
      const { FY26, FY27 } = row.values;
      return {
        ...row,
        // The pooled remainder can hold different partners each year, so it has no change.
        change:
          row.pooled || FY26.value === null || FY27.value === null ? null : FY27.value - FY26.value,
      };
    })
    .sort(
      (a, b) =>
        Number(a.pooled) - Number(b.pooled) || descending(a.values.FY27.value, b.values.FY27.value),
    );
}

export type AttritionSeries = "voluntary" | "involuntary";

/** Both rates of a partner on one row; the import sends them as two rows told apart by `metric`. */
export function partnerRates(rows: MarketRow[]): SeriesRow<AttritionSeries>[] {
  const size = new Map<string, number>();
  for (const row of rows) {
    const count = marketNumber(row, "count");
    if (count !== null) size.set(String(row.values.label), count);
  }
  return bySeries<AttritionSeries>(
    rows,
    ["voluntary", "involuntary"],
    (row) => {
      const metric = String(row.values.metric).toLowerCase();
      if (metric.startsWith("voluntary")) return "voluntary";
      return metric.startsWith("involuntary") ? "involuntary" : undefined;
    },
    (row) => {
      const rate = figure(row, "value");
      return rate.value === null ? rate : { ...rate, value: Math.round(rate.value * 1000) / 10 };
    },
  ).sort(
    (a, b) =>
      Number(a.pooled) - Number(b.pooled) ||
      descending(size.get(a.label) ?? null, size.get(b.label) ?? null),
  );
}

function atp(data: PlanningData, metric: string, period: string): PlanningFigure {
  return figure(
    data.slices.atpKpis?.find(
      (row) => row.values.metric === metric && row.values.period === period,
    ),
  );
}

// i18n-exempt: Imported ATP metric key, not UI copy.
const plannedJoiners = (data: PlanningData) => atp(data, "Total Joiners", "FY27");

/**
 * The imported lever shares, or null when the FY27 joiner total would turn one of them into
 * fewer than five people. With no joiner total there is nothing to multiply a share by.
 */
export function releasedMix(data: PlanningData): LeverMix | null {
  const mix = planningMix(data);
  const joiners = plannedJoiners(data).value;
  if (!mix || joiners === null) return mix;
  return LEVERS.every((lever) => Math.floor((mix[lever] * joiners) / 100) >= 5) ? mix : null;
}

export type ReleasedPlan = {
  mix: LeverMix;
  joiners: number;
  ending: number;
  /** The joiners of each lever; they add up to the joiner total. */
  levers: Record<Lever, number>;
};

/**
 * The FY27 joiner total, the ending headcount and the lever shares give each lever's count,
 * so they are shown together or not at all: every lever, and the staff carried forward,
 * must hold at least five people.
 */
export function releasedPlan(data: PlanningData): ReleasedPlan | null {
  const mix = releasedMix(data);
  const joiners = plannedJoiners(data).value;
  // i18n-exempt: Imported ATP metric key, not UI copy.
  const ending = atp(data, "Ending FTE", "FY27").value;
  if (!mix || joiners === null || ending === null || ending - joiners < 5) return null;
  const levers = isWholeMix(mix) ? leverCounts(allocateJoiners(mix, joiners)) : null;
  return levers && { mix, joiners, ending, levers };
}

/** Ending FY26 headcount with FY27 exits and ending gives back the joiners, so it goes with them. */
export function talentFigures(data: PlanningData) {
  const released = releasedPlan(data) !== null;
  const guard = (item: PlanningFigure): PlanningFigure =>
    released || item.value === null ? item : { value: null, withheld: true };
  return {
    // i18n-exempt: Imported ATP metric keys, not UI copy.
    ceiling: atp(data, "Ending FTE", "FY27"),
    joiners: guard(plannedJoiners(data)),
    // i18n-exempt: Imported ATP metric keys, not UI copy.
    attrition: atp(data, "Total Attrition", "FY27"),
    // i18n-exempt: Imported ATP metric keys, not UI copy.
    prior: guard(atp(data, "Ending FTE", "FY26")),
  };
}

/** Voluntary and other shares of FY27 exits, or null when either side is not shown. */
export function exitShares(data: PlanningData): { voluntary: number; other: number } | null {
  const share = (label: string) => {
    const row = data.slices.exitMix?.find((item) => item.values.label === label);
    return row ? marketNumber(row, "value") : null;
  };
  const voluntary = share("voluntary");
  const other = share("involuntary");
  return voluntary !== null && other !== null && voluntary > 0 && other > 0
    ? { voluntary, other }
    : null;
}

function leverCounts(rows: MarketRow[]): Record<Lever, number> | null {
  const counts = LEVERS.map((lever) => {
    const row = rows.find((item) => item.key === lever);
    return row ? marketNumber(row, "count", true) : null;
  });
  return rows.length === LEVERS.length && counts.every((count) => count !== null && count >= 5)
    ? (Object.fromEntries(LEVERS.map((lever, index) => [lever, counts[index]])) as Record<
        Lever,
        number
      >)
    : null;
}

/** Joiners per lever at the chosen volume, or null when any lever would fall below five. */
export function leverJoiners(data: PlanningData): Record<Lever, number> | null {
  return leverCounts(data.slices.joinerFlow ?? []);
}

export type SliderRange = { min: number; max: number; step: number };
const PRESET_SHARES = { quarter: 0.25, half: 0.5, full: 1, stretch: 1.25 } as const;

/** Volume presets as shares of the FY27 total, moved onto the slider's own steps. */
export function joinerPresets(total: number, { min, max, step }: SliderRange) {
  const presets = Object.entries(PRESET_SHARES)
    .filter(([, share]) => Math.round(total * share) >= min && Math.round(total * share) <= max)
    .map(([key, share]) => ({
      key: key as keyof typeof PRESET_SHARES,
      value: Math.min(max, min + Math.round((Math.round(total * share) - min) / step) * step),
    }));
  return presets.filter(
    (preset, index) => presets.findIndex((other) => other.value === preset.value) === index,
  );
}

export const PIPELINE_HORIZONS = {
  fy27: "FY27",
  // i18n-exempt: Imported reference period predicate, not UI copy.
  fy28: "FY28 & beyond",
} as const;
export type PipelineHorizon = keyof typeof PIPELINE_HORIZONS;

/** Themes of one horizon by value, with the themes that have no released value named apart. */
export function rankedPipeline(rows: MarketRow[], horizon: PipelineHorizon) {
  const current = rows.filter((row) => row.values.period === PIPELINE_HORIZONS[horizon]);
  const priced = current
    .map((row) => ({ row, ...figure(row, "value") }))
    .sort(
      (a, b) => Number(isPooled(a.row)) - Number(isPooled(b.row)) || descending(a.value, b.value),
    );
  const listed = new Set(current.map((row) => String(row.values.label)));
  return {
    themes: priced.flatMap(({ row, value }) => (value === null ? [] : [{ row, value }])),
    withheld: priced.filter((item) => item.withheld).map((item) => item.row),
    unpriced: [
      ...new Map(
        rows
          .filter((row) => !isPooled(row) && !listed.has(String(row.values.label)))
          .map((row) => [String(row.values.label), row]),
      ).values(),
    ],
  };
}

/** Page totals. A total with a hidden part is dropped, because the rest would give that part away. */
export function pipelineFigures(data: PlanningData) {
  const themes = data.slices.themeMap ?? [];
  const pipeline = data.slices.pipelineThemes ?? [];
  const sectionsKnown =
    themes.length > 0 && themes.every((row) => marketNumber(row, "count", true) !== null);
  const total = (rows: MarketRow[], field: string): number | null => {
    const values = rows.map((row) => marketNumber(row, field, field === "count"));
    return sectionsKnown && values.length > 0 && values.every((value) => value !== null)
      ? values.reduce<number>((sum, value) => sum + value!, 0)
      : null;
  };
  const within = (horizon: PipelineHorizon) =>
    pipeline.filter((row) => row.values.period === PIPELINE_HORIZONS[horizon]);
  return {
    /** Null when small sections were pooled, as their number is then unknown. */
    sections: themes.some(isPooled) ? null : themes.length,
    themes: total(themes, "count"),
    fy27: total(within("fy27"), "value"),
    fy28: total(within("fy28"), "value"),
    deals: total(pipeline, "count"),
  };
}

/** Largest first, then withheld rows, then the pooled remainder. */
export function rankedRows(rows: MarketRow[], field = "count"): MarketRow[] {
  return [...rows].sort(
    (a, b) =>
      Number(isPooled(a)) - Number(isPooled(b)) ||
      descending(marketNumber(a, field), marketNumber(b, field)),
  );
}

export type SkillDrillRow = {
  key: string;
  label: string;
  gap: number;
  supply: number;
  demand: number;
};

/**
 * Mapped supply and postings beside the gap, only for skills whose gap is already shown and whose
 * other figures are all five or more: any two of the three give the third. Available supply stays
 * out, because the gap and the postings give the mapped people, and so those not available.
 */
export function skillDrill(data: PlanningData): SkillDrillRow[] {
  const gaps = new Map(
    (data.slices.skillsNeeded ?? [])
      .filter((row) => !isPooled(row))
      .map((row) => [row.key, marketNumber(row, "count", true)]),
  );
  return data.skills.slices.dashboard_skills_readiness_rollup
    .flatMap((row) => {
      const gap = gaps.get(row.key) ?? null;
      const supply = readinessNumber(row, "mapped_supply");
      const demand = readinessNumber(row, "market_demand");
      if (gap === null || supply === null || demand === null) return [];
      if (Math.min(gap, supply, demand) < 5) return [];
      return [{ key: row.key, label: String(row.values.skill_name), gap, supply, demand }];
    })
    .sort((a, b) => b.gap - a.gap);
}
