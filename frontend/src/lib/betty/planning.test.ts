import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allocateJoiners,
  buildPlanningData,
  createScenarioDraft,
  detectDraftConflict,
  emptyPlanning,
  fetchBettyPlanning,
  jtbdCountrySections,
  leverOwnerWorkflow,
  planningAllocation,
  planningMetric,
  PLANNING_SLICES,
  planningMix,
  privateEstimates,
  rebalanceScenarioLevers,
  resolveDraftConflict,
  SCENARIO_PRESETS,
} from "./planning";
import {
  planningFixtureData,
  planningFixtureRows,
  withheldPlanningFixtureRows,
} from "./planning-fixtures";
import { derivedPlanning, planningJoiners } from "./planning-derived";
import { readBettyRows, type BettyRow } from "./tables-source";
import { emptyReadiness, fetchBettyReadiness } from "./readiness";
import { emptyMarket, fetchBettyMarket } from "./market";
vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
vi.mock("./readiness", async (original) => ({
  ...(await original<typeof import("./readiness")>()),
  fetchBettyReadiness: vi.fn(),
}));
vi.mock("./market", async (original) => ({
  ...(await original<typeof import("./market")>()),
  fetchBettyMarket: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
const assumptions = {
  country: "SG",
  horizon: "12 months",
  attrition: 0,
  leadTime: 0,
  confidence: "Medium" as const,
};
const SNAPSHOT = "2026-11-16T00:00:00Z";
const marker = [{ snapshot_at: SNAPSHOT }];
function aggregateRow(overrides: BettyRow): BettyRow {
  return {
    country_code: "SG",
    sector_scope: "all",
    snapshot_at: SNAPSHOT,
    withheld: false,
    scope_marker: false,
    ...overrides,
  };
}
function themeRow(index: number): BettyRow {
  return aggregateRow({
    slice_key: "themeMap",
    row_key: `theme-${index}`,
    payload: JSON.stringify({ label: "growth", count: 8, unit: "count" }),
  });
}
function careerRow(overrides: BettyRow): BettyRow {
  return aggregateRow({
    metric: "career",
    label: "Other",
    current_count: 10,
    pooled: false,
    ...overrides,
  });
}
describe("planning aggregate adapter and arithmetic", () => {
  it("keeps all source preset and edited lever mixes at 100 percent", () => {
    for (const preset of Object.values(SCENARIO_PRESETS)) {
      expect(Object.values(preset).reduce((sum, n) => sum + n, 0)).toBe(100);
      for (const value of [0, 1, 37, 99, 100]) {
        const next = rebalanceScenarioLevers(preset, "build", value);
        expect(next.build).toBe(value);
        expect(Object.values(next).reduce((sum, n) => sum + n, 0)).toBe(100);
      }
    }
  });
  it("sorts current career bands before applying source upper and lower pyramid weights", () => {
    const data = planningFixtureData();
    data.demand.slices.clusterGap = [
      {
        key: "safe",
        withheld: false,
        values: {
          skill_cluster: "Cloud",
          open_roles: 100,
          with_pipeline: 50,
          coverage_percent: 50,
        },
      },
    ];
    const mix = planningMix(data)!;
    const first = derivedPlanning(data, mix, 240, assumptions).slices.scenarioPyramid;
    data.slices.currentPyramid = [...data.slices.currentPyramid!].reverse();
    expect(derivedPlanning(data, mix, 240, assumptions).slices.scenarioPyramid).toEqual(first);
    expect(first?.map((row) => row.values.label)).toEqual(["MD", "Senior Manager", "Manager"]);
  });
  it("reads any firm's leadership band as the top band, not one named firm's", () => {
    const data = planningFixtureData();
    data.demand.slices.clusterGap = [
      {
        key: "safe",
        withheld: false,
        values: {
          skill_cluster: "Cloud",
          open_roles: 100,
          with_pipeline: 50,
          coverage_percent: 50,
        },
      },
    ];
    data.slices.currentPyramid![0]!.values.label = "Northwind leadership";
    const mix = planningMix(data)!;
    const labels = derivedPlanning(data, mix, 240, assumptions).slices.scenarioPyramid?.map(
      (row) => row.values.label,
    );
    expect(labels).toEqual(["MD", "Senior Manager", "Manager"]);
  });
  it("reads scoped aggregates through Tables and reuses existing scenario producers", async () => {
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockResolvedValue(planningFixtureRows());
    const fixture = planningFixtureData();
    vi.mocked(fetchBettyReadiness).mockResolvedValue(fixture.skills);
    vi.mocked(fetchBettyMarket).mockResolvedValue(fixture.demand);
    const data = await fetchBettyPlanning("scenario", { country: "SG", sector: "all" });
    expect(data.skills).toEqual(fixture.skills);
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_planning_native",
      expect.objectContaining({
        filters: [
          { column: "country_code", op: "eq", value: "SG" },
          { column: "sector_scope", op: "eq", value: "all" },
          { column: "snapshot_at", op: "eq", value: SNAPSHOT },
          { column: "slice_key", op: "in", value: [...PLANNING_SLICES, "__scope__"] },
        ],
      }),
    );
    expect(fetchBettyMarket).toHaveBeenCalledWith("ddss-sea", { country: "SG", sector: "all" });
  });
  it("reads only marker metadata if the current snapshot is ambiguous", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce([...marker, ...marker]);
    expect(await fetchBettyPlanning("automation", { country: "SG", sector: "all" })).toEqual(
      emptyPlanning(),
    );
    expect(readBettyRows).toHaveBeenCalledTimes(1);
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_planning_native",
      expect.objectContaining({ columns: ["snapshot_at"], limit: 2 }),
    );
  });
  it("refuses sector substitution without reading country data", async () => {
    expect(await fetchBettyPlanning("automation", { country: "TH", sector: "hps" })).toEqual(
      emptyPlanning(),
    );
    expect(readBettyRows).not.toHaveBeenCalled();
  });
  it("uses each country's latest marker including an empty import", () => {
    const rows = planningFixtureRows();
    rows.push({ ...rows[0], snapshot_at: "2026-11-17T00:00:00Z" });
    expect(buildPlanningData(rows, "SG").slices).toEqual({});
    expect(buildPlanningData(planningFixtureRows("TH"), "SG").slices).toEqual({});
  });
  it("never invents a default mix or accepts missing shares", () => {
    expect(planningMix(emptyPlanning())).toBeNull();
    const data = planningFixtureData();
    expect(planningMix(data)).toEqual({ build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 });
    data.slices.levers![0]!.values.value = null;
    expect(planningMix(data)).toBeNull();
  });
  it("allocates whole joiners with source remainder ordering", () => {
    const rows = allocateJoiners({ build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 }, 240);
    expect(rows.map((r) => r.values.count)).toEqual([96, 72, 36, 24, 12]);
    expect(rows.reduce((sum, r) => sum + Number(r.values.count), 0)).toBe(240);
  });
  it("suppresses small modeled cells and one secondary while preserving large cells", () => {
    const row = (label: string, count: number) => ({
      key: label,
      withheld: false,
      values: { label, count, unit: "count" },
    });
    const hidden = privateEstimates([row("large", 30), row("medium", 20), row("private", 3)]);
    expect(JSON.stringify(hidden)).not.toContain('"private"');
    expect(hidden.find((r) => r.key === "large")?.values.count).toBe(30);
    expect(hidden.find((r) => r.key === "medium")?.values.count).toBeNull();
    const pooled = privateEstimates([row("large", 30), row("a", 3), row("b", 2)]);
    expect(pooled.find((r) => r.values._pooled)?.values.count).toBe(5);
  });
  it("preserves missing, hidden, zero, percentages and source compact dollars", () => {
    const row = (unit: string, value: number | null, count: number | null = value) => ({
      key: unit,
      withheld: false,
      values: { unit, value, count },
    });
    expect(planningMetric(row("ratio", 0.04))).toBe("4.0%");
    expect(planningMetric(row("currency", 150000000))).toBe("$150M");
    expect(planningMetric(row("count", 0))).toBeNull();
    expect(planningMetric(row("count", 3))).toBeNull();
    expect(planningMetric(row("count", null))).toBeNull();
  });
  it("derives source joiner flow and refuses scenario estimates from incomplete coverage", () => {
    const data = planningFixtureData();
    const mix = planningMix(data)!;
    expect(planningJoiners(data)).toBe(240);
    let result = derivedPlanning(data, mix, 240, assumptions);
    expect(result.slices.joinerFlow![0]!.values.count).toBe(96);
    expect(result.slices.bridge!.map((r) => r.values.count)).toEqual([960, 240]);
    expect(result.slices.skillsNeeded!.length).toBeGreaterThan(0);
    data.demand.slices.clusterGap = [
      {
        key: "safe",
        withheld: false,
        values: {
          skill_cluster: "Cloud",
          open_roles: 100,
          with_pipeline: 50,
          coverage_percent: 50,
        },
      },
    ];
    result = derivedPlanning(data, mix, 240, assumptions);
    expect(result.slices.scenarioDemand![0]!.values.count).toBe(101);
    data.demand.slices.clusterGap[0]!.values.with_pipeline = null;
    expect(
      derivedPlanning(data, mix, 240, assumptions).slices.scenarioContributions,
    ).toBeUndefined();
  });
  it("preserves the imported demand gap and never reconstructs a missing gap", () => {
    const data = planningFixtureData();
    const source = data.skills.slices.dashboard_skills_readiness_rollup[0]!;
    source.values.demand_gap = 99;
    const label = source.values.skill_name;
    expect(
      derivedPlanning(data, planningMix(data), 240, assumptions).slices.skillsNeeded?.find(
        (row) => row.values.label === label,
      )?.values.count,
    ).toBe(99);
    source.values.demand_gap = null;
    expect(
      derivedPlanning(data, planningMix(data), 240, assumptions).slices.skillsNeeded?.some(
        (row) => row.values.label === label,
      ),
    ).toBe(false);
  });
  it("reads every page of the planning aggregate before building the slices", async () => {
    const firstPage = [
      aggregateRow({
        slice_key: "__scope__",
        row_key: "__scope__",
        payload: "{}",
        scope_marker: true,
      }),
      ...Array.from({ length: 99 }, (_, index) => themeRow(index)),
    ];
    const secondPage = [
      aggregateRow({
        slice_key: "atpKpisV2",
        row_key: "ending",
        payload: JSON.stringify({
          label: "Ending FTE",
          metric: "Ending FTE",
          period: "FY27",
          count: 240,
          unit: "count",
        }),
      }),
    ];
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockImplementation(async (_sourceName, options) =>
        options.skip === 0 ? firstPage : secondPage,
      );
    const data = await fetchBettyPlanning("automation", { country: "SG", sector: "all" });
    expect(readBettyRows).toHaveBeenNthCalledWith(
      3,
      "agg_planning_native",
      expect.objectContaining({ skip: 100 }),
    );
    expect(data.slices.themeMap).toHaveLength(99);
    expect(data.slices.atpKpis).toHaveLength(1);
    expect(data.skills).toEqual(emptyReadiness());
    expect(data.demand).toEqual(emptyMarket());
    expect(fetchBettyReadiness).not.toHaveBeenCalled();
    expect(fetchBettyMarket).not.toHaveBeenCalled();
  });
  it("refuses a planning aggregate that does not end within the paging bound", async () => {
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockResolvedValue(Array.from({ length: 100 }, () => themeRow(0)));
    const run = fetchBettyPlanning("automation", { country: "SG", sector: "all" });
    await expect(run).rejects.toThrow("paging bound");
    expect(readBettyRows).toHaveBeenCalledTimes(21);
  });
  it("refuses a current career aggregate that does not end within the paging bound", async () => {
    const fixture = planningFixtureData();
    vi.mocked(fetchBettyReadiness).mockResolvedValue(fixture.skills);
    vi.mocked(fetchBettyMarket).mockResolvedValue(fixture.demand);
    const careerPage = Array.from({ length: 100 }, () => careerRow({}));
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockImplementation(async (sourceName) =>
        sourceName === "agg_sg_landscape_career" ? careerPage : planningFixtureRows(),
      );
    const run = fetchBettyPlanning("scenario", { country: "SG", sector: "all" });
    await expect(run).rejects.toThrow("Current career aggregate exceeds Tables paging bound");
    expect(readBettyRows).toHaveBeenCalledTimes(22);
  });
  it("builds the current pyramid from the latest career snapshot across pages", async () => {
    const firstPage = [
      ...Array.from({ length: 99 }, (_, index) =>
        careerRow({ metric: "other", label: `Filler ${index}` }),
      ),
      careerRow({ label: "MD", current_count: 100 }),
    ];
    const secondPage = [
      careerRow({ label: "Manager", current_count: null, withheld: true }),
      careerRow({ label: "Stale", snapshot_at: "2026-11-15T00:00:00Z" }),
      careerRow({ metric: "__scope__", label: "__scope__", scope_marker: true }),
    ];
    const fixture = planningFixtureData();
    vi.mocked(fetchBettyReadiness).mockResolvedValue(fixture.skills);
    vi.mocked(fetchBettyMarket).mockResolvedValue(fixture.demand);
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockImplementation(async (sourceName, options) => {
        if (sourceName !== "agg_sg_landscape_career") return planningFixtureRows();
        return options.skip === 0 ? firstPage : secondPage;
      });
    const data = await fetchBettyPlanning("scenario", { country: "SG", sector: "all" });
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_sg_landscape_career",
      expect.objectContaining({ skip: 100 }),
    );
    expect(data.slices.currentPyramid).toEqual([
      {
        key: "MD",
        withheld: false,
        values: { label: "MD", count: 100, unit: "count", _pooled: false },
      },
      {
        key: "Manager",
        withheld: true,
        values: { label: "Manager", count: null, unit: "count", _pooled: false },
      },
    ]);
  });
  it("reads scenario inputs for another country without the career aggregate", async () => {
    const fixture = planningFixtureData("TH");
    vi.mocked(fetchBettyReadiness).mockResolvedValue(fixture.skills);
    vi.mocked(fetchBettyMarket).mockResolvedValue(fixture.demand);
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(marker)
      .mockResolvedValue(planningFixtureRows("TH"));
    const data = await fetchBettyPlanning("scenario", { country: "TH", sector: "all" });
    expect(readBettyRows).toHaveBeenCalledTimes(2);
    expect(fetchBettyReadiness).toHaveBeenCalledWith({ country: "TH", sector: "all" });
    expect(fetchBettyMarket).toHaveBeenCalledWith("ddss-sea", { country: "TH", sector: "all" });
    expect(data.slices.currentPyramid).toEqual(fixture.slices.currentPyramid);
  });
  it("splits a changed share evenly when the other levers carry no weight", () => {
    const mix = { build: 100, buy: 0, borrow: 0, rent: 0, bot: 0 };
    expect(rebalanceScenarioLevers(mix, "build", 40)).toEqual({
      build: 40,
      buy: 15,
      borrow: 15,
      rent: 15,
      bot: 15,
    });
  });
  it("gives the rounding surplus to the largest other lever, even after a smaller one", () => {
    const mix = { build: 100, buy: 0, borrow: 1, rent: 1, bot: 1 };
    expect(rebalanceScenarioLevers(mix, "build", 0)).toEqual({
      build: 0,
      buy: 0,
      borrow: 34,
      rent: 33,
      bot: 33,
    });
  });
  it("takes the rounding excess from the largest other lever when shares overshoot", () => {
    const mix = { build: 96, buy: 1, borrow: 1, rent: 2, bot: 0 };
    expect(rebalanceScenarioLevers(mix, "build", 90)).toEqual({
      build: 90,
      buy: 3,
      borrow: 3,
      rent: 4,
      bot: 0,
    });
  });
  it("clamps a changed share to the 0 to 100 range before rebalancing", () => {
    const mix = { build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 };
    expect(rebalanceScenarioLevers(mix, "build", 150).build).toBe(100);
    expect(rebalanceScenarioLevers(mix, "build", -5)).toEqual({
      build: 0,
      buy: 50,
      borrow: 25,
      rent: 17,
      bot: 8,
    });
  });
  it("rejects the entire linked set, including retained raw shares, before projection", () => {
    expect(PLANNING_SLICES).not.toContain("levers");
    expect(PLANNING_SLICES).not.toContain("atpKpis");
    const rows = withheldPlanningFixtureRows();
    rows.push(aggregateRow({ slice_key: "levers", payload: "not-json" }));
    const data = buildPlanningData(rows, "SG");
    expect(data.slices.levers).toBeUndefined();
    expect(planningJoiners(data)).toBeNull();
    expect(data.slices.atpKpis?.some((row) => row.values.metric === "Total Joiners")).toBe(false);
    expect(allocateJoiners({ build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 }, 37)).toEqual([]);
    expect(derivedPlanning(data, null, null, assumptions).slices.exitMix).toHaveLength(2);
  });
  it("only exposes complete positions separated by safe per-lever differences", () => {
    const data = planningFixtureData();
    const plan = planningAllocation(data)!;
    expect(plan.range).toEqual({ min: 120, max: 240, step: 120 });
    const low = derivedPlanning(data, plan.mix, 120, assumptions).slices.joinerFlow!;
    const high = derivedPlanning(data, plan.mix, 240, assumptions).slices.joinerFlow!;
    expect(low.map((row) => row.values.count)).toEqual([48, 36, 18, 12, 6]);
    high.forEach((row, i) => {
      expect(Number(row.values.count) - Number(low[i]!.values.count)).toBeGreaterThanOrEqual(5);
    });
    for (const n of [1, 37, 119, 121, 239, 241, 360]) {
      expect(planningAllocation(data, n)).toBeNull();
      expect(derivedPlanning(data, plan.mix, n, assumptions).slices.joinerFlow).toEqual([]);
    }
  });
  it("rejects incomplete, ambiguous and masked inputs and a small carried balance", () => {
    const data = planningFixtureData();
    const levers = data.slices.levers!;
    data.slices.levers = [...levers, levers[0]!];
    expect(planningMix(data)).toBeNull();
    data.slices.levers = levers;
    levers[0]!.values.value = 39;
    expect(planningMix(data)).toBeNull();
    levers[0]!.values.value = 40;
    levers[0]!.withheld = true;
    levers[0]!.values._withheld_fields = [];
    expect(planningMix(data)).toBeNull();
    levers[0]!.withheld = false;
    data.slices.atpKpis![0]!.values.count = 244;
    expect(planningMix(data)).toBeNull();
    data.slices.atpKpis![0]!.values.count = 245;
    expect(planningMix(data)).not.toBeNull();
  });
  it("refuses a lever share outside 0 to 100 and a mix with no weight at all", () => {
    const data = planningFixtureData();
    const build = data.slices.levers![0]!;
    build.values.value = -1;
    expect(planningMix(data)).toBeNull();
    build.values.value = 101;
    expect(planningMix(data)).toBeNull();
    for (const row of data.slices.levers!) row.values.value = 0;
    expect(planningMix(data)).toBeNull();
  });
  it("formats weeks, percentages and large counts for display", () => {
    const metric = (unit: string, value: number, count = value) => ({
      key: unit,
      withheld: false,
      values: { unit, value, count },
    });
    expect(planningMetric(metric("weeks", 6.44))).toBe("6.4");
    expect(planningMetric(metric("percent", 37.5))).toBe("37.5%");
    expect(planningMetric(metric("count", 1200))).toBe("1,200");
  });
  it("keeps every lever owner pending: no aggregate names an owner", () => {
    const owners = leverOwnerWorkflow(planningFixtureData());
    expect(owners.map((row) => [row.lever, row.owner, row.status, row.mixKnown])).toEqual([
      ["build", null, "pending", true],
      ["buy", null, "pending", true],
      ["borrow", null, "pending", true],
      ["rent", null, "pending", true],
      ["bot", null, "pending", true],
    ]);
    expect(leverOwnerWorkflow(emptyPlanning()).every((row) => row.mixKnown === false)).toBe(true);
  });
  it("groups JTBD themes by their stamped country, skipping rows without one", () => {
    expect(jtbdCountrySections(planningFixtureData()).map((section) => section.country)).toEqual([
      "SG",
    ]);
    const unscoped = planningFixtureData();
    unscoped.slices.themeMap = unscoped.slices.themeMap!.map((row) => ({
      ...row,
      values: { ...row.values, country_code: undefined },
    }));
    expect(jtbdCountrySections(unscoped)).toEqual([]);
    const data = planningFixtureData();
    data.slices.themeMap = [
      { key: "sg", withheld: false, values: { label: "growth", country_code: "SG", count: 8 } },
      { key: "th", withheld: false, values: { label: "growth", country_code: "TH", count: 5 } },
      {
        key: "sg2",
        withheld: false,
        values: { label: "lighthouse", country_code: "SG", count: 3 },
      },
      { key: "none", withheld: false, values: { label: "growth", count: 1 } },
    ];
    expect(jtbdCountrySections(data)).toEqual([
      {
        country: "SG",
        themes: [data.slices.themeMap![0], data.slices.themeMap![2]],
      },
      { country: "TH", themes: [data.slices.themeMap![1]] },
    ]);
  });
  it("saves browser-local scenario drafts and recovers from snapshot conflicts", () => {
    const draft = createScenarioDraft({
      name: "Balanced FY27",
      country: "SG",
      snapshot: "2026-11-16T00:00:00Z",
      mix: { build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 },
      joiners: 240,
      assumptions,
    });
    expect(draft.name).toBe("Balanced FY27");
    expect(draft.snapshot).toBe("2026-11-16T00:00:00Z");
    expect(detectDraftConflict(draft, "2026-11-16T00:00:00Z")).toBe(false);
    expect(detectDraftConflict(draft, "2026-11-17T00:00:00Z")).toBe(true);
    expect(detectDraftConflict(draft, null)).toBe(false);
    expect(resolveDraftConflict(draft, "latest", "2026-11-17T00:00:00Z")).toBeNull();
    expect(resolveDraftConflict(draft, "mine", "2026-11-17T00:00:00Z")).toMatchObject({
      name: "Balanced FY27",
      snapshot: "2026-11-17T00:00:00Z",
      joiners: 240,
    });
  });
});
