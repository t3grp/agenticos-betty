import { marketNumber, marketWithheld, type MarketData, type MarketRow } from "./market";
import {
  isWithheldCount,
  readinessNumber,
  type ReadinessData,
  type ReadinessRow,
} from "./readiness";
import { isUnknownCategory } from "./landscape-supplements";

/** Fewest ratings behind an average score. */
const MIN_SCORE_COUNT = 10;
/** Roles counted per sector, as betty-next's sector rows. */
const SECTOR_ROLES = 5;

export const RATING_DIMENSIONS = [
  "career_opportunities",
  "compensation_and_benefits",
  "culture_and_values",
  "diversity_and_inclusion",
  "senior_leadership",
  "work_life_balance",
] as const;
export type RatingDimension = (typeof RATING_DIMENSIONS)[number];

const hiddenCount = (row: MarketRow, field: string) => {
  const value = Number(row.values[field] ?? 0);
  return marketWithheld(row, field) || (value > 0 && value < 5);
};
const byCount = (a: { count: number }, b: { count: number }) => b.count - a.count;

/**
 * Gross hires from each employer. The source keeps the larger side of a pair in `flow_count` and
 * hires less departures in `net_change`, so hires from a net-losing employer are derived. A row
 * whose direction contradicts its net change supports no count, and a count under five is withheld.
 */
export function talentWon(data: MarketData | undefined): {
  rows: { name: string; count: number }[];
  withheld: boolean;
} {
  const names = new Map<string, number>();
  let withheld = false;
  for (const row of data?.slices.talentFlow ?? []) {
    if (row.values._pooled === true || hiddenCount(row, "flow_count")) {
      withheld = true;
      continue;
    }
    const name = String(row.values.company_name ?? "").trim();
    const flow = marketNumber(row, "flow_count", true);
    const net = marketNumber(row, "net_change");
    if (!name || flow === null || net === null || Math.abs(net) > flow) continue;
    const direction = String(row.values.flow_direction ?? "");
    const agrees = /^(winning_from|inflow|from_competitor)$/.test(direction)
      ? net > 0
      : /^(losing_to|outflow|to_competitor)$/.test(direction)
        ? net < 0
        : net === 0;
    if (!agrees) continue;
    const hires = net >= 0 ? flow : flow + net;
    if (hires >= 5) names.set(name, (names.get(name) ?? 0) + hires);
    else if (hires > 0) withheld = true;
  }
  return { rows: [...names].map(([name, count]) => ({ name, count })).sort(byCount), withheld };
}

/** The employer rating over all reviews. A score backed by too few ratings is left out. */
export function employerRating(data: MarketData | undefined): {
  overall: number | null;
  reviews: number | null;
  dimensions: { key: RatingDimension; value: number }[];
} | null {
  const row = data?.slices.glassdoorSegments?.find((entry) => entry.values.segment === "all");
  if (!row) return null;
  const score = (field: string) =>
    (marketNumber(row, `${field}_count`, true) ?? 0) >= MIN_SCORE_COUNT
      ? marketNumber(row, `${field}_avg`)
      : null;
  const overall = score("overall");
  const dimensions = RATING_DIMENSIONS.flatMap((key) => {
    const value = score(key);
    return value === null ? [] : [{ key, value }];
  }).sort((a, b) => b.value - a.value);
  if (overall === null && !dimensions.length) return null;
  return { overall, reviews: marketNumber(row, "review_count", true), dimensions };
}

/**
 * Job postings per sector over its most-posted roles. A sector with a withheld role among those
 * has no total, since the sum of the rest would understate it.
 */
export function sectorPressure(
  data: MarketData | undefined,
): { sector: string; count: number | null }[] {
  const sectors = new Map<string, MarketRow[]>();
  for (const row of data?.slices.sectorPulse ?? []) {
    const sector = String(row.values.priority_sector ?? "").trim();
    if (row.values._pooled === true || !sector || isUnknownCategory(sector)) continue;
    sectors.set(sector, [...(sectors.get(sector) ?? []), row]);
  }
  return [...sectors]
    .map(([sector, rows]) => {
      const counts = rows
        .flatMap((row) => marketNumber(row, "posting_count", true) ?? [])
        .sort((a, b) => b - a)
        .slice(0, SECTOR_ROLES);
      const understated =
        counts.length < SECTOR_ROLES && rows.some((row) => hiddenCount(row, "posting_count"));
      return {
        sector,
        count: understated || !counts.length ? null : counts.reduce((sum, value) => sum + value, 0),
      };
    })
    .sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
}

export type ReadinessOutcome = {
  /** Mean score of the measured capabilities. */
  average: number | null;
  /** The measured capability with the lowest score. */
  lowest: string | null;
  measured: { label: string; current: number; target: number }[];
  /** No job-posting demand to score against. */
  notMeasured: string[];
  /** Capabilities whose supply or demand is under five or withheld. */
  withheld: number;
};

/** Readiness against target, widest shortfall first, one row per capability. */
export function readinessOutcome(data: ReadinessData | undefined): ReadinessOutcome {
  const seen = new Set<string>();
  const scores: { label: string; score: number }[] = [];
  const outcome: ReadinessOutcome = {
    average: null,
    lowest: null,
    measured: [],
    notMeasured: [],
    withheld: 0,
  };
  for (const row of data?.slices.dashboard_skills_readiness_rollup ?? []) {
    const key = String(row.values.capability_key ?? row.values.skill_name ?? "");
    if (!key || row.values._pooled === true || row.values.readiness_scope === "out_of_scope")
      continue;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = String(row.values.skill_name ?? key);
    const current = readinessNumber(row, "readiness_score");
    const target = readinessNumber(row, "target_readiness_score");
    if (current !== null) {
      scores.push({ label, score: current });
      if (target !== null) outcome.measured.push({ label, current, target });
    } else if (unscored(row)) outcome.notMeasured.push(label);
    else outcome.withheld += 1;
  }
  if (scores.length) {
    outcome.average = Math.round(scores.reduce((sum, row) => sum + row.score, 0) / scores.length);
    outcome.lowest = scores.reduce((a, b) => (b.score < a.score ? b : a)).label;
  }
  outcome.measured.sort((a, b) => b.target - b.current - (a.target - a.current));
  return outcome;
}

/** No demand to score against, or visible counts with no score: not a withheld figure. */
function unscored(row: ReadinessRow): boolean {
  const demand = readinessNumber(row, "market_demand");
  return (
    demand === 0 ||
    (!isWithheldCount(demand) && !isWithheldCount(readinessNumber(row, "mapped_supply")))
  );
}
