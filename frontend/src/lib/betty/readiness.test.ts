import { describe, expect, it, vi } from "vitest";
import {
  buildReadinessData,
  buildReadinessExploration,
  buildReadinessPillars,
  buildScopedReadinessData,
  buildSkillsGapQuadrant,
  decisionForQuadrant,
  fetchBettyReadiness,
  fetchBettyReadinessExploration,
  fetchBettyReadinessPillars,
  readinessNumber,
} from "./readiness";
import {
  READINESS_EXPLORATION_PAYLOAD,
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
  READINESS_PILLAR_SETTING_ROWS,
  READINESS_TABLE_FIXTURES,
} from "./readiness-fixtures";
import { readBettyRows } from "./tables-source";
vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
const cell = (extra = {}) => ({
  country_code: "SG",
  sector_scope: "all",
  slice_key: "dashboard_skills_readiness_rollup",
  row_key: "synthetic",
  snapshot_at: "2026-11-16T00:00:00Z",
  scope_marker: false,
  withheld: false,
  payload: JSON.stringify({
    skill_name: "Synthetic capability",
    mapped_supply: 25,
    market_demand: 50,
    readiness_score: null,
    target_readiness_score: 80,
  }),
  ...extra,
});
describe("readiness aggregate adapter", () => {
  it("uses fresh markers to remove absent retained rows", () => {
    const data = buildReadinessData([
      cell({ snapshot_at: "2026-11-15" }),
      cell({ slice_key: "__scope__", scope_marker: true, snapshot_at: "2026-11-16" }),
    ]);
    expect(data.slices.dashboard_skills_readiness_rollup).toEqual([]);
  });
  it("preserves unmeasured scores and hides only flagged cells", () => {
    const data = buildReadinessData([
      cell({
        payload: {
          mapped_supply: 30,
          market_demand: null,
          readiness_score: null,
          _withheld_fields: ["market_demand"],
        },
      }),
    ]);
    const row = data.slices.dashboard_skills_readiness_rollup[0]!;
    expect(readinessNumber(row, "mapped_supply")).toBe(30);
    expect(readinessNumber(row, "market_demand")).toBeNull();
    expect(readinessNumber(row, "readiness_score")).toBeNull();
    expect(
      readinessNumber(
        {
          key: "target",
          withheld: true,
          values: { target_readiness_score: 80, _withheld_fields: ["mapped_supply"] },
        },
        "target_readiness_score",
      ),
    ).toBe(80);
  });
  it("fails malformed payloads rather than returning an empty chart", () => {
    expect(() => buildReadinessData([cell({ payload: "[1]" })])).toThrow();
    expect(() => buildReadinessData([cell({ payload: "broken" })])).toThrow();
  });
  it("reports a positive target shortfall and never derives it from hidden operands", () => {
    const row = {
      key: "gap",
      withheld: false,
      values: { readiness_score: 60, target_readiness_score: 80, readiness_gap: -20 },
    };
    expect(readinessNumber(row, "gap_to_target")).toBe(20);
    expect(
      readinessNumber(
        { ...row, values: { readiness_score: 90, target_readiness_score: 80 } },
        "gap_to_target",
      ),
    ).toBe(0);
    expect(
      readinessNumber(
        { ...row, values: { ...row.values, _withheld_fields: ["readiness_score"] } },
        "gap_to_target",
      ),
    ).toBeNull();
  });
  it("refuses a row from a slice the adapter does not know", () => {
    expect(() => buildReadinessData([cell({ slice_key: "retired_slice" })])).toThrow(
      "Unknown readiness slice",
    );
  });
  it("does not read unsupported sectors", async () => {
    vi.mocked(readBettyRows).mockClear();
    expect((await fetchBettyReadiness({ country: "SG", sector: "hps" })).snapshot).toBeNull();
    expect(readBettyRows).not.toHaveBeenCalled();
  });
  it("reads all aggregate pages and applies scope filters", async () => {
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, index) => cell({ row_key: String(index) })),
      )
      .mockResolvedValueOnce([cell()]);
    const data = await fetchBettyReadiness({ country: "SG", sector: "all" });
    expect(data.slices.dashboard_skills_readiness_rollup).toHaveLength(101);
    expect(readBettyRows).toHaveBeenLastCalledWith(
      "agg_readiness_native",
      expect.objectContaining({
        skip: 100,
        filters: [{ column: "sector_scope", op: "eq", value: "all" }],
      }),
    );
  });
  it("partitions Thailand rows from other countries", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce([cell({ country_code: "TH" })]);
    const data = await fetchBettyReadiness({ country: "TH", sector: "all" });
    expect(data.slices.dashboard_skills_readiness_rollup).toHaveLength(1);
    expect(readBettyRows).toHaveBeenLastCalledWith(
      "agg_readiness_native",
      expect.objectContaining({
        filters: [{ column: "sector_scope", op: "eq", value: "all" }],
      }),
    );
  });
  it("selects latest markers independently and keeps country cells separate", () => {
    const data = buildScopedReadinessData(
      [
        cell({
          country_code: "SG",
          snapshot_at: "2026-11-15",
          payload: { skill_name: "Synthetic SG", mapped_supply: 50 },
        }),
        cell({
          country_code: "TH",
          snapshot_at: "2026-11-16",
          payload: { skill_name: "Synthetic TH", mapped_supply: 25 },
        }),
        cell({
          country_code: "TH",
          snapshot_at: "2026-11-14",
          row_key: "stale",
          payload: { skill_name: "Stale", mapped_supply: 999 },
        }),
      ],
      "SG",
    );
    expect(
      data.slices.dashboard_skills_readiness_rollup.map((row) => row.values.skill_name),
    ).toEqual(["Synthetic SG"]);
    expect(data.peers.TH?.map((row) => row.values.skill_name)).toEqual(["Synthetic TH"]);
    expect(data.peers.SG?.[0]?.values.mapped_supply).toBe(50);
  });
  it("rejects an aggregate that fills every Tables page", async () => {
    vi.mocked(readBettyRows).mockResolvedValue(Array.from({ length: 100 }, () => cell()));
    await expect(fetchBettyReadiness({ country: "SG", sector: "all" })).rejects.toThrow(
      "Readiness aggregate exceeds Tables paging bound",
    );
    vi.mocked(readBettyRows).mockReset();
  });
});

describe("skills-gap quadrant", () => {
  it("applies the source decision bands", () => {
    expect(decisionForQuadrant(80, 10)).toBe("Hire urgently");
    expect(decisionForQuadrant(80, 60)).toBe("Defend");
    expect(decisionForQuadrant(30, 60)).toBe("Monitor");
    expect(decisionForQuadrant(30, 10)).toBe("Deprioritize");
  });
  it("ranks the top 8 by market demand then displays the top 5", () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      key: `cap-${index}`,
      withheld: false,
      values: {
        skill_name: `Synthetic ${index}`,
        capability_key: `synthetic-${index}`,
        market_demand: 100 - index * 10,
        mapped_supply: 50,
      },
    }));
    const { ranked, displayed } = buildSkillsGapQuadrant(rows);
    expect(ranked).toHaveLength(8);
    expect(displayed).toHaveLength(5);
    expect(displayed.map((point) => point.demand)).toEqual([100, 90, 80, 70, 60]);
    expect(displayed[0]?.demandIndex).toBe(100);
    expect(displayed[0]?.decision).toBe("Defend");
  });
  it("indexes supply and demand against the maxima within the ranked 8", () => {
    const data = buildReadinessData(READINESS_TABLE_FIXTURES);
    const { displayed } = buildSkillsGapQuadrant(data.slices.dashboard_skills_readiness_rollup);
    expect(displayed.map((point) => point.capability)).toEqual([
      "Synthetic cloud",
      "Synthetic data",
      "Synthetic security",
    ]);
    expect(displayed[0]).toMatchObject({ supplyIndex: 100, demandIndex: 100 });
    expect(displayed[1]).toMatchObject({ supplyIndex: 75, demandIndex: 56 });
    expect(displayed[1]?.decision).toBe("Monitor");
  });
  it("never ranks pooled totals, out-of-scope rows, or zero-demand capabilities", () => {
    const { ranked } = buildSkillsGapQuadrant([
      {
        key: "pooled",
        withheld: false,
        values: { skill_name: "Pooled", market_demand: 999, mapped_supply: 999, _pooled: true },
      },
      {
        key: "oos",
        withheld: false,
        values: {
          skill_name: "Out",
          readiness_scope: "out_of_scope",
          market_demand: 999,
          mapped_supply: 999,
        },
      },
      {
        key: "zero",
        withheld: false,
        values: { skill_name: "Zero", market_demand: 0, mapped_supply: 10 },
      },
      {
        key: "one",
        withheld: false,
        values: { skill_name: "One", market_demand: 10, mapped_supply: 5 },
      },
    ]);
    expect(ranked.map((point) => point.capability)).toEqual(["One"]);
  });
});

describe("readiness pillars", () => {
  const pillars = () =>
    buildReadinessPillars({
      outcomeRows: READINESS_PILLAR_OUTCOME_ROWS,
      pillarRows: READINESS_PILLAR_ROWS,
      settingRows: READINESS_PILLAR_SETTING_ROWS,
      draftRowCount: 0,
      skillRows: [],
    })!;
  it("groups capabilities by pillar with the rule action and reason", () => {
    const result = pillars();
    expect(result.pillars.find((pillar) => pillar.key === "functional")?.capabilities).toEqual([
      expect.objectContaining({ capability: "Synthetic cloud", action: "Train", readiness: 66 }),
      expect.objectContaining({ capability: "Synthetic data", action: "On track", readiness: 90 }),
    ]);
    expect(result.pillars.find((pillar) => pillar.key === "industry")?.capabilities[0]).toEqual(
      expect.objectContaining({
        capability: "Synthetic security",
        action: "Hire",
        overrideApplied: true,
      }),
    );
    expect(result.actionCounts).toMatchObject({
      Train: 1,
      Hire: 1,
      "On track": 1,
      "Not assessed": 1,
    });
  });
  it("never drops an unassigned capability and averages only measured scores", () => {
    const result = pillars();
    const unassigned = result.pillars.find((pillar) => pillar.key === "unassigned");
    expect(unassigned?.capabilities).toHaveLength(1);
    expect(unassigned?.capabilities[0]?.readiness).toBeNull();
    expect(result.pillars.find((pillar) => pillar.key === "functional")).toMatchObject({
      averageReadiness: 78,
      measuredCount: 2,
    });
  });
  it("marks the panel draft when any outcome is draft", () => {
    expect(pillars().draft).toBe(true);
  });
  it("returns null with no outcomes rather than an empty verdict", () => {
    expect(
      buildReadinessPillars({
        outcomeRows: [],
        pillarRows: READINESS_PILLAR_ROWS,
        settingRows: [],
        draftRowCount: 0,
        skillRows: [],
      }),
    ).toBeNull();
  });
  it("leaves the per-skill drill-down pending", () => {
    expect(pillars().pillars.every((pillar) => pillar.skills === null)).toBe(true);
  });
  it("reads the pillar tables for the country and returns null when they are absent", async () => {
    vi.mocked(readBettyRows).mockImplementation(async (name: string) => {
      if (name === "readiness_rule_outcomes") return READINESS_PILLAR_OUTCOME_ROWS;
      if (name === "readiness_pillars") return READINESS_PILLAR_ROWS;
      if (name === "readiness_rule_settings") return READINESS_PILLAR_SETTING_ROWS;
      return [];
    });
    const result = await fetchBettyReadinessPillars({ country: "SG", sector: "all" });
    expect(result?.pillars).toHaveLength(7);
    expect(readBettyRows).toHaveBeenCalledWith(
      "readiness_rule_outcomes",
      expect.objectContaining({
        filters: [{ column: "country_code", op: "eq", value: "SG" }],
      }),
    );
    vi.mocked(readBettyRows).mockResolvedValue([]);
    expect(await fetchBettyReadinessPillars({ country: "SG", sector: "all" })).toBeNull();
    const calls = vi.mocked(readBettyRows).mock.calls.length;
    expect(await fetchBettyReadinessPillars({ country: "SG", sector: "hps" })).toBeNull();
    expect(vi.mocked(readBettyRows).mock.calls.length).toBe(calls);
    vi.mocked(readBettyRows).mockReset();
  });
});

describe("readiness exploration", () => {
  it("keeps only charts with rows and drops the removed diagnostic titles", () => {
    const groups = buildReadinessExploration(READINESS_EXPLORATION_PAYLOAD);
    expect(groups.map((group) => group.title)).toEqual([
      "Skills exploration",
      "Learning exploration",
    ]);
    expect(groups[0]?.charts.map((chart) => chart.title)).toEqual(["Top skills"]);
    expect(groups[0]?.charts[0]?.rows).toHaveLength(3);
    expect(groups[1]?.charts[0]?.rows).toEqual([{ label: "Synthetic course", value: 40 }]);
  });
  it("returns no groups for a malformed payload", () => {
    expect(buildReadinessExploration(null)).toEqual([]);
    expect(buildReadinessExploration({ chartGroups: "nope" })).toEqual([]);
  });
  it("reads the latest employee-headcount diagnostics payload for the country", async () => {
    vi.mocked(readBettyRows).mockImplementation(async (name: string) => {
      if (name === "headcount_workbook_diagnostics")
        return [
          {
            source_file_id: "synthetic-source",
            scope: "SG",
            payload: JSON.stringify(READINESS_EXPLORATION_PAYLOAD),
          },
        ];
      if (name === "source_files")
        return [
          {
            source_file_id: "synthetic-source",
            source_family: "employee_headcount",
            snapshot_date: "2026-11-01",
            ingested_at: "2026-11-01T00:00:00Z",
          },
        ];
      return [];
    });
    const groups = await fetchBettyReadinessExploration({ country: "SG", sector: "all" });
    expect(groups).toHaveLength(2);
    expect(await fetchBettyReadinessExploration({ country: "SG", sector: "hps" })).toEqual([]);
    vi.mocked(readBettyRows).mockReset();
  });
});
