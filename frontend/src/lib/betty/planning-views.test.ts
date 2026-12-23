import { describe, expect, it } from "vitest";
import type { MarketRow } from "./market";
import { emptyPlanning, type PlanningData } from "./planning";
import { derivedPlanning } from "./planning-derived";
import { planningFixtureData } from "./planning-fixtures";
import {
  exitShares,
  joinerPresets,
  leverJoiners,
  partnerRates,
  partnerYears,
  pipelineFigures,
  rankedPipeline,
  releasedMix,
  releasedPlan,
  skillDrill,
  talentFigures,
} from "./planning-views";

const row = (values: Record<string, unknown>, withheld = false): MarketRow => ({
  key: `${values.label}/${values.metric ?? ""}/${values.period ?? ""}`,
  withheld,
  values,
});
const setKpi = (data: PlanningData, metric: string, period: string, count: number) => {
  data.slices.atpKpis!.find(
    (item) => item.values.metric === metric && item.values.period === period,
  )!.values.count = count;
};
const assumptions = {
  country: "SG",
  horizon: "12 months",
  attrition: 0,
  leadTime: 0,
  confidence: "Medium",
} as const;

describe("partner rows", () => {
  it("puts the two attrition rates of a partner on one row", () => {
    const rows = partnerRates([
      row({ label: "B", metric: "Involuntary attrition", value: 0.011, count: 50 }),
      row({ label: "A", metric: "Voluntary attrition", value: 0.0415, count: 90 }),
      row({ label: "B", metric: "Voluntary attrition", value: 0.03, count: 50 }),
      row({ label: "A", metric: "Involuntary attrition", value: null, count: null }, true),
    ]);
    expect(rows.map((item) => item.label)).toEqual(["A", "B"]);
    expect(rows[0]!.values).toEqual({
      voluntary: { value: 4.2, withheld: false },
      involuntary: { value: null, withheld: true },
    });
    expect(rows[1]!.values.voluntary.value).toBe(3);
    expect(rows[1]!.values.involuntary.value).toBe(1.1);
  });

  it("groups headcount by year, largest FY27 first and the pooled rest last", () => {
    const rows = partnerYears([
      row({ label: "Other (<5 each)", period: "FY27", count: 900, _pooled: true }),
      row({ label: "Other (<5 each)", period: "FY26", count: 800, _pooled: true }),
      row({ label: "Small", period: "FY27", count: 40 }),
      row({ label: "Large", period: "FY26", count: 210 }),
      row({ label: "Large", period: "FY27", count: 200 }),
      row({ label: "Large", period: "FY25", count: 3 }),
    ]);
    expect(rows.map((item) => [item.label, item.change])).toEqual([
      ["Large", -10],
      ["Small", null],
      ["Other (<5 each)", null],
    ]);
    expect(rows[0]!.values.FY25.value).toBeNull();
    expect(rows[1]!.values.FY26).toEqual({ value: null, withheld: false });
  });
});

describe("released plan", () => {
  it("releases the joiners, ceiling and shares together", () => {
    const data = planningFixtureData();
    expect(releasedPlan(data)).toMatchObject({ joiners: 240, ending: 1200 });
    expect(talentFigures(data).joiners.value).toBe(240);
    expect(talentFigures(data).prior.value).toBe(1100);
  });

  it.each([
    [
      "a lever would hold fewer than five",
      (data: PlanningData) => setKpi(data, "Total Joiners", "FY27", 90),
    ],
    [
      "fewer than five are carried forward",
      (data: PlanningData) => setKpi(data, "Ending FTE", "FY27", 243),
    ],
    ["a share is missing", (data: PlanningData) => void data.slices.levers!.pop()],
    [
      "the shares do not add up to 100",
      (data: PlanningData) => void (data.slices.levers![0]!.values.value = 30),
    ],
  ])("withholds the set, and the FY26 total that would give it back, when %s", (_, change) => {
    const data = planningFixtureData();
    change(data);
    expect(releasedPlan(data)).toBeNull();
    const figures = talentFigures(data);
    expect(figures.joiners).toEqual({ value: null, withheld: true });
    expect(figures.prior).toEqual({ value: null, withheld: true });
  });

  it("accepts fractional shares that add up to 100, give or take their rounding", () => {
    const data = planningFixtureData();
    const set = (...shares: number[]) =>
      shares.forEach((share, index) => (data.slices.levers![index]!.values.value = share));
    const total = () =>
      Object.values(releasedPlan(data)!.levers).reduce((sum, count) => sum + count, 0);
    setKpi(data, "Total Joiners", "FY27", 1000);
    set(32.5, 27.5, 15, 10, 15);
    expect(releasedPlan(data)?.levers).toEqual({
      build: 325,
      buy: 275,
      borrow: 150,
      rent: 100,
      bot: 150,
    });
    set(33.3, 33.3, 11.1, 11.1, 11.1);
    expect(total()).toBe(1000);
  });

  it("adds the joiners of each lever up to the joiner total", () => {
    const data = planningFixtureData();
    // Rounded one by one, 37.5 and 12.5 would give 251.
    setKpi(data, "Total Joiners", "FY27", 250);
    expect(releasedPlan(data)?.levers).toEqual({
      build: 100,
      buy: 75,
      borrow: 38,
      rent: 25,
      bot: 12,
    });
  });

  it("keeps the lever mix without ATP totals, and withholds it beside joiners when a lever is under five", () => {
    const data = planningFixtureData();
    const mix = { build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 };
    setKpi(data, "Total Joiners", "FY27", 90);
    expect(releasedMix(data)).toBeNull();
    data.slices.atpKpis = data.slices.atpKpis!.filter((row) => row.values.metric !== "Ending FTE");
    expect(releasedMix(data)).toBeNull();
    data.slices.atpKpis = [];
    expect(releasedMix(data)).toEqual(mix);
    expect(releasedPlan(data)).toBeNull();
  });

  it("splits joiners by lever only while every lever has five", () => {
    const data = planningFixtureData();
    const mix = releasedPlan(data)!.mix;
    const at = (joiners: number) => leverJoiners(derivedPlanning(data, mix, joiners, assumptions));
    expect(at(240)).toEqual({ build: 96, buy: 72, borrow: 36, rent: 24, bot: 12 });
    expect(at(60)).toBeNull();
    expect(leverJoiners(emptyPlanning())).toBeNull();
  });

  it("shows exit shares only when both sides have people", () => {
    const data = planningFixtureData();
    const shares = () => exitShares(derivedPlanning(data, null, null, assumptions));
    expect(shares()).toEqual({ voluntary: 70, other: 30 });
    setKpi(data, "Voluntary Attrition", "FY27", 0);
    expect(shares()).toBeNull();
    setKpi(data, "Voluntary Attrition", "FY27", 97);
    expect(shares()).toBeNull();
  });
});

describe("joiner presets", () => {
  it("offers a quarter, half, the plan and a stretch", () => {
    expect(joinerPresets(640, { min: 1, max: 800, step: 1 })).toEqual([
      { key: "quarter", value: 160 },
      { key: "half", value: 320 },
      { key: "full", value: 640 },
      { key: "stretch", value: 800 },
    ]);
  });
  it("stays on the slider's steps and drops what the range leaves out", () => {
    expect(joinerPresets(640, { min: 265, max: 790, step: 75 })).toEqual([
      { key: "half", value: 340 },
      { key: "full", value: 640 },
    ]);
  });
});

describe("pipeline", () => {
  const deals = (label: string, period: string, value: number | null, extra = {}) =>
    row(
      { label, period, section: "growth", value, count: 5, unit: "currency", ...extra },
      value === null,
    );

  it("ranks one horizon and names themes that are withheld or unpriced", () => {
    const rows = [
      deals("Small", "FY27", 10),
      deals("Other (remaining)", "FY27", 99, { _pooled: true }),
      deals("Hidden", "FY27", null),
      deals("Large", "FY27", 50),
      deals("Later", "FY28 & beyond", 70),
    ];
    const ranked = rankedPipeline(rows, "fy27");
    expect(ranked.themes.map((item) => item.row.values.label)).toEqual([
      "Large",
      "Small",
      "Other (remaining)",
    ]);
    expect(ranked.withheld.map((item) => item.values.label)).toEqual(["Hidden"]);
    expect(ranked.unpriced.map((item) => item.values.label)).toEqual(["Later"]);
  });

  it("adds page totals only when no part is withheld", () => {
    const data = planningFixtureData();
    expect(pipelineFigures(data)).toEqual({
      sections: 2,
      themes: 13,
      fy27: 230_000_000,
      fy28: 200_000_000,
      deals: 24,
    });
    data.slices.pipelineThemes![0]!.withheld = true;
    expect(pipelineFigures(data)).toMatchObject({ fy27: null, fy28: 200_000_000, deals: null });
    data.slices.themeMap![1]!.withheld = true;
    expect(pipelineFigures(data)).toMatchObject({ themes: null, fy28: null });
  });
});

describe("skill drill", () => {
  const skill = (key: string, supply: number, demand: number, extra = {}) => ({
    key,
    withheld: false,
    values: {
      skill_name: key,
      capability_key: key,
      mapped_supply: supply,
      available_supply: supply,
      market_demand: demand,
      demand_gap: Math.max(0, demand - supply),
      ...extra,
    },
  });

  it("shows the mapped supply the gap is measured from, never the available one", () => {
    const data = planningFixtureData();
    data.skills.slices.dashboard_skills_readiness_rollup = [
      skill("synthetic", 120, 180, { available_supply: 117 }),
    ];
    const [row] = skillDrill(derivedPlanning(data, null, null, assumptions));
    expect(row).toMatchObject({ gap: 60, supply: 120, demand: 180 });
    expect(Object.values(row!)).not.toContain(117);
  });

  it("drops a skill when any of its three figures is withheld, under five or held for a small pool", () => {
    const data = planningFixtureData();
    data.skills.slices.dashboard_skills_readiness_rollup = [
      skill("held beside the small gap", 20, 60),
      skill("wider", 20, 90),
      skill("few people", 3, 50),
      skill("small gap", 50, 53),
      skill("hidden supply", 20, 95, { _withheld_fields: ["mapped_supply"] }),
    ];
    const drill = skillDrill(derivedPlanning(data, null, null, assumptions));
    expect(drill.map((item) => item.key)).toEqual(["wider"]);
    expect(drill[0]).toMatchObject({ gap: 70, supply: 20, demand: 90 });
  });
});
