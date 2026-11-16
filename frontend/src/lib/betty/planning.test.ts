import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allocateJoiners,
  buildPlanningData,
  emptyPlanning,
  fetchBettyPlanning,
  planningMetric,
  planningMix,
  privateEstimates,
  rebalanceScenarioLevers,
  SCENARIO_PRESETS,
} from "./planning";
import { planningFixtureData, planningFixtureRows } from "./planning-fixtures";
import { derivedPlanning, planningJoiners } from "./planning-derived";
import { readBettyRows } from "./tables-source";
import { fetchBettyReadiness } from "./readiness";
import { fetchBettyMarket } from "./market";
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
  it("reads scoped aggregates through Tables and reuses existing scenario producers", async () => {
    vi.mocked(readBettyRows).mockResolvedValue(planningFixtureRows());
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
        ],
      }),
    );
    expect(fetchBettyMarket).toHaveBeenCalledWith("ddss-sea", { country: "SG", sector: "all" });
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
});
