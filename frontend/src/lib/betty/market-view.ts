import { directionKey, isNotStated, isRemainder } from "./market-labels";
import {
  marketNumber,
  marketWithheld,
  REVIEW_COUNTRIES,
  type MarketData,
  type MarketRow,
} from "./market";

/** Fewest ratings behind a score, reviews behind a segment and reviews behind a quarter. */
export const MIN_SCORE_COUNT = 10;
export const MIN_SEGMENT_COUNT = 20;
export const SCORE_FIELDS = [
  "overall",
  "work_life_balance",
  "culture_and_values",
  "diversity_and_inclusion",
  "career_opportunities",
  "compensation_and_benefits",
  "senior_leadership",
] as const;
export type ScoreField = (typeof SCORE_FIELDS)[number];
const TREND_QUARTERS = 12;

/** Slices that hold other countries too, so they say nothing about the country on the page. */
const SHARED_SLICES = new Set([
  "glassdoorCountries",
  "glassdoorComparisonQuarters",
  "glassdoorGlobalBenchmark",
]);
export function hasCountryEvidence(data: MarketData): boolean {
  return Object.entries(data.slices).some(
    ([slice, rows]) => !SHARED_SLICES.has(slice) && rows.length > 0,
  );
}

/**
 * The country's job posting totals. The import can add a pooled row that only marks a withheld
 * count, and it may come first, so the totals are the row that is not pooled.
 */
export function postingTotals(data: MarketData): MarketRow | undefined {
  return data.slices.postingKpis?.find((row) => row.values._pooled !== true);
}

/** A count that is 1-4, or that the import withheld. */
export function isHiddenCount(row: MarketRow, field: string): boolean {
  if (marketWithheld(row, field)) return true;
  const value = Number(row.values[field] ?? 0);
  return value > 0 && value < 5;
}

/**
 * A stored rate as a percentage. A "ratio" is always a fraction, so 1.2 is 120%. A "rate" may be stored
 * either way, so a value above 1 is read as a percentage already.
 */
export function ratePercent(
  row: MarketRow | undefined,
  field: string,
  scale: "rate" | "ratio" = "rate",
): number | null {
  const value = row ? marketNumber(row, field) : null;
  if (value === null) return null;
  return Math.round(scale === "ratio" || Math.abs(value) <= 1 ? value * 1000 : value * 10) / 10;
}

export type RankedRow = {
  row: MarketRow;
  label: string;
  /** Null when the figure is withheld. */
  value: number | null;
  pooled: boolean;
  remainder: boolean;
};
type RankMetric = { field: string; kind?: "count" | "rate" | "value"; countField?: string };

/** Largest first. Remainders follow the ranking, and withheld figures close the list. */
export function rankRows(
  rows: readonly MarketRow[],
  labelField: string,
  { field, kind = "count", countField }: RankMetric,
): RankedRow[] {
  const ranked = rows.flatMap((row): RankedRow[] => {
    const value =
      kind === "rate" ? ratePercent(row, field) : marketNumber(row, field, kind === "count");
    const hidden =
      kind === "count"
        ? isHiddenCount(row, field)
        : marketWithheld(row, field) || (countField ? isHiddenCount(row, countField) : false);
    if (value === null && !hidden) return [];
    const label = String(row.values[labelField] ?? "");
    const pooled = row.values._pooled === true;
    return [
      { row, label, value: hidden ? null : value, pooled, remainder: pooled || isRemainder(label) },
    ];
  });
  const group = (item: RankedRow) => (item.value === null ? 2 : item.remainder ? 1 : 0);
  return ranked.sort((a, b) => group(a) - group(b) || (b.value ?? 0) - (a.value ?? 0));
}

/** Postings that do not state an attribute. Null when a withheld part would make the total wrong. */
export function notStatedShare(
  rows: readonly RankedRow[],
): { missing: number; total: number } | null {
  if (rows.some((item) => item.value === null)) return null;
  const sum = (items: readonly RankedRow[]) =>
    items.reduce((total, item) => total + (item.value ?? 0), 0);
  const missing = sum(rows.filter((item) => !item.pooled && isNotStated(item.label)));
  return missing > 0 ? { missing, total: sum(rows) } : null;
}

export type FlowEntry = { name: string; count: number; employers: number };
export type FlowSide = { total: number; entries: FlowEntry[] };
export type TalentFlow = {
  gained: FlowSide;
  lost: FlowSide;
  net: { row: MarketRow; name: string; value: number }[];
  /** Employers with no usable gross count. */
  excluded: number;
  /** Some moves are left out because fewer than five people made them. */
  withheld: boolean;
};

function flowSide(moves: readonly { name: string; count: number }[], limit: number): FlowSide {
  const ranked = [...moves].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const total = ranked.reduce((sum, move) => sum + move.count, 0);
  const head = ranked.length > limit ? ranked.slice(0, limit - 1) : ranked;
  const tail = ranked.slice(head.length);
  return {
    total,
    entries: [
      ...head.map((move) => ({ ...move, employers: 1 })),
      ...(tail.length > 0
        ? [
            {
              name: "",
              count: tail.reduce((sum, move) => sum + move.count, 0),
              employers: tail.length,
            },
          ]
        : []),
    ],
  };
}

/**
 * Gross arrivals and departures per employer. `flow_count` is the larger of the two and `net_change`
 * is arrivals less departures, so the smaller side is derived; a derived side under five is withheld
 * like any other small count. A row whose direction contradicts its net change is left out.
 */
export function talentFlow(rows: readonly MarketRow[], limit = 6): TalentFlow {
  const gained: { name: string; count: number }[] = [];
  const lost: { name: string; count: number }[] = [];
  const net: TalentFlow["net"] = [];
  let excluded = 0;
  let withheld = false;
  for (const row of rows) {
    const name = String(row.values.company_name ?? "").trim();
    if (row.values._pooled === true || isHiddenCount(row, "flow_count")) {
      withheld = true;
      continue;
    }
    if (!name) continue;
    const flow = marketNumber(row, "flow_count", true);
    const change = marketNumber(row, "net_change");
    if (change !== null) net.push({ row, name, value: change });
    const direction = directionKey(row.values.flow_direction);
    const agrees =
      change !== null &&
      (direction === "gained" ? change > 0 : direction === "lost" ? change < 0 : change === 0);
    if (flow === 0 && change === 0) continue;
    if (flow === null || change === null || !direction || !agrees || Math.abs(change) > flow) {
      excluded += 1;
      continue;
    }
    const sides = [
      [gained, change >= 0 ? flow : flow + change],
      [lost, change <= 0 ? flow : flow - change],
    ] as const;
    for (const [side, count] of sides) {
      if (count >= 5) side.push({ name, count });
      else if (count > 0) withheld = true;
    }
  }
  return { gained: flowSide(gained, limit), lost: flowSide(lost, limit), net, excluded, withheld };
}

/** An average with the ratings behind it. Too few ratings leaves the average null. */
export type Score = { average: number | null; count: number | null; hidden: boolean };
function scoreOf(row: MarketRow | undefined, averageField: string, countField: string): Score {
  if (!row) return { average: null, count: null, hidden: false };
  const count = marketNumber(row, countField, true);
  return {
    average: count !== null && count >= MIN_SCORE_COUNT ? marketNumber(row, averageField) : null,
    count,
    hidden: isHiddenCount(row, countField),
  };
}
/** The work-life rating of one job title, which needs as many ratings as any other score. */
export function titleWorkLife(row: MarketRow): Score {
  return scoreOf(row, "average_work_life_balance_rating", "work_life_balance_count");
}
const TITLE_SPLIT = ["current_review_count", "former_review_count"];
/** A job title's review count. The total is shown too, so one small side withholds both sides. */
export function titleReviewsHidden(row: MarketRow, field: string): boolean {
  return (TITLE_SPLIT.includes(field) ? TITLE_SPLIT : [field]).some((part) =>
    isHiddenCount(row, part),
  );
}
export function reviewScore(row: MarketRow | undefined, field: ScoreField): Score {
  return scoreOf(row, `${field}_avg`, `${field}_count`);
}
export function reviewSegment(
  rows: readonly MarketRow[] | undefined,
  country: string,
  segment: "all" | "current" | "former",
): MarketRow | undefined {
  const row = rows?.find(
    (item) => item.values.country_code === country && item.values.segment === segment,
  );
  if (!row || segment === "all") return row;
  const count = marketNumber(row, "review_count", true);
  return count !== null && count >= MIN_SEGMENT_COUNT ? row : undefined;
}

export type QuarterTrend = {
  quarters: string[];
  series: { country: string; points: Score[] }[];
};
/** The twelve quarters up to the latest one any country reports. */
export function quarterTrend(rows: readonly MarketRow[]): QuarterTrend {
  const position = (label: unknown) => {
    const match = /^(\d{4})-Q([1-4])$/.exec(String(label));
    return match ? Number(match[1]) * 4 + Number(match[2]) - 1 : null;
  };
  const latest = Math.max(-1, ...rows.map((row) => position(row.values.quarter) ?? -1));
  if (latest < 0) return { quarters: [], series: [] };
  const axis = Array.from({ length: TREND_QUARTERS }, (_, i) => latest - TREND_QUARTERS + 1 + i);
  return {
    quarters: axis.map((index) => `${Math.floor(index / 4)} Q${(index % 4) + 1}`),
    series: REVIEW_COUNTRIES.map((country) => ({
      country,
      own: rows.filter((row) => row.values.country_code === country),
    }))
      .filter(({ own }) => own.length > 0)
      .map(({ country, own }) => ({
        country,
        points: axis.map((index) => {
          const row = own.find((item) => position(item.values.quarter) === index);
          return row
            ? scoreOf(row, "average_overall_rating", "review_count")
            : { average: null, count: 0, hidden: false };
        }),
      })),
  };
}

export type Verdict =
  | { kind: "grew" | "fell"; count: number }
  | { kind: "flat" | "none" }
  | { kind: "openJobs"; count: number }
  | { kind: "rating"; rating: number; count: number }
  | { kind: "tension"; label: string; score: number };
/** The strongest figure the country has: headcount movement, open roles, employer rating, then skill tension. */
export function marketVerdict(data: MarketData): Verdict {
  const metrics = data.slices.countryMetrics?.[0];
  const trend = data.slices.workforceTrend?.[0];
  const net =
    (trend ? marketNumber(trend, "net_change") : null) ?? (metrics ? snapshotNet(metrics) : null);
  if (net !== null)
    return net === 0 ? { kind: "flat" } : { kind: net > 0 ? "grew" : "fell", count: Math.abs(net) };
  const open = metrics ? marketNumber(metrics, "open_job_count", true) : null;
  if (open) return { kind: "openJobs", count: open };
  const reviews = data.slices.glassdoorSegments?.find((row) => row.values.segment === "all");
  const { average, count } = reviewScore(reviews, "overall");
  if (average !== null && count !== null) return { kind: "rating", rating: average, count };
  const top = rankRows(data.slices.tensionScores ?? [], "skill_category", {
    field: "tension_score",
    kind: "value",
  })[0];
  return top?.value != null && top.label
    ? { kind: "tension", label: top.label, score: top.value }
    : { kind: "none" };
}

/** The snapshot stores a missing net change as 0, so 0 counts only when arrivals match departures. */
function snapshotNet(row: MarketRow): number | null {
  const net = marketNumber(row, "net_change");
  if (net !== 0) return net;
  const hires = marketNumber(row, "hire_count", true);
  return hires && hires === marketNumber(row, "departure_count", true) ? 0 : null;
}

/** Postings per sector across role families. A sector with a withheld part has no total. */
export function sectorDemand(rows: readonly MarketRow[]): RankedRow[] {
  const named = rows.filter((row) => row.values._pooled !== true);
  const sectors = [...new Set(named.map((row) => String(row.values.priority_sector ?? "")))];
  const totals = sectors.map((sector): MarketRow => {
    const own = named.filter((row) => String(row.values.priority_sector ?? "") === sector);
    const withheld = own.some((row) => isHiddenCount(row, "posting_count"));
    return {
      key: sector,
      withheld,
      values: {
        sector,
        posting_count: own.reduce(
          (sum, row) => sum + (marketNumber(row, "posting_count", true) ?? 0),
          0,
        ),
      },
    };
  });
  return rankRows(totals, "sector", { field: "posting_count" });
}
