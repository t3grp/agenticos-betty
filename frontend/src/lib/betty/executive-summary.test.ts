import { describe, expect, it } from "vitest";

import { employerRating, readinessOutcome, sectorPressure, talentWon } from "./executive-summary";
import { emptyMarket, type MarketRow } from "./market";
import { emptyReadiness } from "./readiness";

const row = (values: Record<string, unknown>, index: number): MarketRow => ({
  key: String(index),
  values,
  withheld: false,
});
const market = (slice: string, rows: Record<string, unknown>[]) => ({
  ...emptyMarket(),
  slices: { [slice]: rows.map(row) },
});
const flow = (company_name: string, flow_direction: string, flow_count: number, net: number) => ({
  company_name,
  flow_direction,
  flow_count,
  net_change: net,
});

describe("talentWon", () => {
  it("ranks gross hires, deriving them for an employer that takes more people than it gives", () => {
    const won = talentWon(
      market("talentFlow", [
        flow("Employer Alpha", "losing_to", 30, -18),
        flow("Employer Beta", "winning_from", 25, 11),
      ]),
    );
    expect(won).toEqual({
      rows: [
        { name: "Employer Beta", count: 25 },
        { name: "Employer Alpha", count: 12 },
      ],
      withheld: false,
    });
  });

  it("withholds pooled rows and hires under five, listed or derived", () => {
    const won = talentWon(
      market("talentFlow", [
        flow("Employer Alpha", "losing_to", 30, -27),
        flow("Employer Beta", "winning_from", 3, 3),
        { ...flow("Other (<5 each)", "winning_from", 9, 9), _pooled: true },
      ]),
    );
    expect(won).toEqual({ rows: [], withheld: true });
  });

  it("drops a row whose direction contradicts its net change", () => {
    expect(
      talentWon(market("talentFlow", [flow("Employer Alpha", "winning_from", 30, -6)])).rows,
    ).toEqual([]);
  });
});

describe("employerRating", () => {
  const all = {
    segment: "all",
    review_count: 60,
    overall_avg: 3.6,
    overall_count: 60,
    culture_and_values_avg: 3.1,
    culture_and_values_count: 40,
    senior_leadership_avg: 4.4,
    senior_leadership_count: 9,
    work_life_balance_avg: 3.9,
    work_life_balance_count: 41,
  };

  it("ranks the scores and leaves out one with too few ratings", () => {
    expect(employerRating(market("glassdoorSegments", [all]))).toEqual({
      overall: 3.6,
      reviews: 60,
      dimensions: [
        { key: "work_life_balance", value: 3.9 },
        { key: "culture_and_values", value: 3.1 },
      ],
    });
  });

  it("is null with no score at all", () => {
    expect(employerRating(market("glassdoorSegments", [{ segment: "all" }]))).toBeNull();
    expect(employerRating(undefined)).toBeNull();
  });
});

describe("sectorPressure", () => {
  const posting = (priority_sector: string, posting_count: number | null, extra = {}) => ({
    priority_sector,
    posting_count,
    ...extra,
  });

  it("adds up the five most-posted roles of each sector", () => {
    const rows = [40, 35, 30, 25, 20, 15].map((count) => posting("Sector A", count));
    expect(sectorPressure(market("sectorPulse", [posting("Sector B", 60), ...rows]))).toEqual([
      { sector: "Sector A", count: 150 },
      { sector: "Sector B", count: 60 },
    ]);
  });

  it("gives no total for a sector with a withheld role, and skips pooled and unmapped rows", () => {
    expect(
      sectorPressure(
        market("sectorPulse", [
          posting("Sector A", 40),
          posting("Sector A", null, { _withheld_fields: ["posting_count"] }),
          posting("Other (<5 each)", 12, { _pooled: true }),
          posting("Unspecified", 70),
        ]),
      ),
    ).toEqual([{ sector: "Sector A", count: null }]);
  });
});

describe("readinessOutcome", () => {
  const capability = (
    skill_name: string,
    readiness_score: number | null,
    target_readiness_score: number | null,
    extra: Record<string, unknown> = {},
  ) => ({
    capability_key: skill_name,
    skill_name,
    readiness_score,
    target_readiness_score,
    market_demand: 20,
    mapped_supply: 15,
    ...extra,
  });
  const readiness = (rows: Record<string, unknown>[]) => {
    const data = emptyReadiness();
    data.slices.dashboard_skills_readiness_rollup = rows.map(row);
    return data;
  };

  it("averages the measured capabilities and puts the widest shortfall first", () => {
    const outcome = readinessOutcome(
      readiness([
        capability("Capability A", 70, 80),
        capability("Capability B", 41, 75),
        capability("Capability B", 99, 99),
        capability("Capability C", 5, 90, { readiness_scope: "out_of_scope" }),
      ]),
    );
    expect(outcome.average).toBe(56);
    expect(outcome.lowest).toBe("Capability B");
    expect(outcome.measured.map((item) => item.label)).toEqual(["Capability B", "Capability A"]);
  });

  it("keeps a capability with no demand apart from one whose counts are withheld", () => {
    const outcome = readinessOutcome(
      readiness([
        capability("Capability A", null, 60, { market_demand: 0 }),
        capability("Capability B", 33, 60, { market_demand: 3 }),
      ]),
    );
    expect(outcome).toEqual({
      average: null,
      lowest: null,
      measured: [],
      notMeasured: ["Capability A"],
      withheld: 1,
    });
  });
});
