import { describe, expect, it, vi } from "vitest";
import {
  buildReadinessData,
  buildReadinessExploration,
  buildReadinessPillars,
  buildScopedReadinessData,
  buildSkillsGapQuadrant,
  decisionForQuadrant,
  diagnosticChartRows,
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
import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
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
    ).toBeNull();
  });
  it("fails malformed payloads rather than returning an empty chart", () => {
    expect(() => buildReadinessData([cell({ payload: "[1]" })])).toThrow();
    expect(() => buildReadinessData([cell({ payload: "broken" })])).toThrow();
  });
  it("reports a positive target shortfall and never derives it from hidden operands", () => {
    // Demand and supply are visible here; a row without them has its readiness and target withheld.
    const row = {
      key: "gap",
      withheld: false,
      values: {
        readiness_score: 60,
        target_readiness_score: 80,
        readiness_gap: -20,
        market_demand: 40,
        mapped_supply: 40,
      },
    };
    expect(readinessNumber(row, "gap_to_target")).toBe(20);
    expect(
      readinessNumber(
        { ...row, values: { ...row.values, readiness_score: 90, target_readiness_score: 80 } },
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
    expect(decisionForQuadrant(80, 10)).toBe("hireUrgently");
    expect(decisionForQuadrant(80, 60)).toBe("defend");
    expect(decisionForQuadrant(30, 60)).toBe("monitor");
    expect(decisionForQuadrant(30, 10)).toBe("deprioritize");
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
    expect(displayed[0]?.decision).toBe("defend");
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
    expect(displayed[1]?.decision).toBe("monitor");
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

describe("readiness edge cases", () => {
  // Tables cells are scalars; a live row can still carry an already-parsed JSON object.
  const objectPayload = (value: object) => value as unknown as string;
  const row = (values: Record<string, unknown>) => ({ key: "synthetic", withheld: false, values });

  it("treats missing quadrant indexes as zero", () => {
    expect(decisionForQuadrant(undefined, null)).toBe("deprioritize");
  });

  it("ranks quadrant rows by key and label, and withholds a capability with no supply value", () => {
    const { ranked } = buildSkillsGapQuadrant([
      row({ capability_key: "", skill_name: "", market_demand: 9 }),
      row({ market_demand: 9 }),
      row({ capability_key: "dup", skill_name: "First", market_demand: 5, mapped_supply: 2 }),
      row({ capability_key: "dup", skill_name: "Second", market_demand: 50, mapped_supply: 2 }),
      row({ skill_name: "Named", market_demand: 5 }),
      row({ capability_key: "key-only", market_demand: 5, mapped_supply: 9 }),
      row({ capability_key: "no-demand", skill_name: "None", market_demand: null }),
    ]);
    // "First" has supply of 2, a count under five: withheld, so it is not ranked or plotted.
    expect(ranked.map((point) => [point.capability, point.supply])).toEqual([["key-only", 9]]);
  });

  it("withholds unknown supply from the quadrant instead of plotting it at zero", () => {
    const { ranked, unplotted, withheld } = buildSkillsGapQuadrant([
      row({
        capability_key: "unknown",
        skill_name: "Unknown supply",
        market_demand: 90,
        mapped_supply: null,
      }),
      row({ capability_key: "zero", skill_name: "Real zero", market_demand: 80, mapped_supply: 0 }),
      row({ capability_key: "known", skill_name: "Known", market_demand: 10, mapped_supply: 10 }),
    ]);
    // The unknown row has no point and no decision. The real zero is a count under five, so it is
    // withheld too: neither is ranked, plotted or decided.
    expect(ranked.map((point) => [point.capability, point.supply, point.decision])).toEqual([
      // Alone among the ranked rows, Known indexes to 100 on both axes: the decision is Defend.
      ["Known", 10, "defend"],
    ]);
    // Both are counted, not dropped silently.
    expect(unplotted).toBe(1);
    expect(withheld).toBe(1);
  });

  it("maps pillar rows with defaults, unknown pillars and unassigned capabilities", () => {
    const result = buildReadinessPillars({
      outcomeRows: [
        { capability_key: "k1", pillar_key: "mystery", readiness_score: "", action: "Bogus" },
        {
          capability_key: "k2",
          capability_name: "Beta",
          pillar_key: "mystery",
          readiness_score: 50,
          target_readiness_score: 60,
          market_demand: 4,
          mapped_supply: 3,
          expert_plus: 2,
          bench: 1,
          action: "Train",
          reason: "synthetic reason",
          override_applied: 1,
        },
        {
          capability_key: "k3",
          capability_name: "Alpha",
          pillar_key: "mystery",
          readiness_score: 50,
        },
        { capability_key: "k4", pillar_key: "", readiness_score: "abc" },
        { capability_key: "k5", pillar_key: "defined", readiness_score: null },
        { capability_key: "k6", pillar_key: "defined" },
      ],
      pillarRows: [
        { pillar_key: "defined", label: "Defined" },
        { pillar_key: "first", label: "First", description: "synthetic", sort_order: -1 },
      ],
      settingRows: [
        { setting_key: "bare" },
        {
          setting_key: "full",
          setting_value: 3,
          unit: "pct",
          rule_group: "group",
          description: "synthetic",
        },
      ],
      draftRowCount: 0,
      skillRows: [],
    })!;
    expect(result.pillars.map((pillar) => pillar.key)).toEqual([
      "first",
      "defined",
      "unassigned",
      "mystery",
    ]);
    const mystery = result.pillars.find((pillar) => pillar.key === "mystery")!;
    // Every row here lacks a demand or supply count (unknown, or 3 and 4 under five), so none is a
    // fully visible row and none contributes to the header's measured count.
    expect(mystery).toMatchObject({ label: "mystery", description: "", measuredCount: 0 });
    expect(mystery.capabilities.map((capability) => capability.capability)).toEqual([
      "Alpha",
      "Beta",
      "k1",
    ]);
    // Beta's demand (4) and supply (3) are under five: its target, reason and action are withheld.
    // The counts themselves stay on the row, where the view shows them as withheld.
    expect(mystery.capabilities[1]).toMatchObject({
      target: null,
      demand: 4,
      mappedSupply: 3,
      expertPlus: 2,
      bench: 1,
      reason: "",
      overrideApplied: true,
    });
    expect(mystery.capabilities[2]).toMatchObject({
      action: "Not assessed",
      readiness: null,
      target: null,
      demand: null,
      mappedSupply: null,
      reason: "",
      overrideApplied: false,
    });
    const unassigned = result.pillars.find((pillar) => pillar.key === "unassigned");
    expect(unassigned?.capabilities[0]).toMatchObject({ readiness: null });
    expect(result.settings).toEqual([
      { key: "bare", value: "", unit: "", group: "", description: "" },
      { key: "full", value: "3", unit: "pct", group: "group", description: "synthetic" },
    ]);
    expect(result.draft).toBe(false);
  });

  it("keeps missing pillar values as null, not zero, and a real zero as zero", () => {
    const result = buildReadinessPillars({
      outcomeRows: [
        {
          capability_key: "missing",
          pillar_key: "defined",
          target_readiness_score: null,
          market_demand: "",
          mapped_supply: null,
        },
        {
          capability_key: "zeros",
          pillar_key: "defined",
          target_readiness_score: 0,
          market_demand: 0,
          mapped_supply: 0,
          expert_plus: 0,
          bench: 0,
        },
      ],
      pillarRows: [{ pillar_key: "defined", label: "Defined" }],
      settingRows: [],
      draftRowCount: 0,
      skillRows: [],
    });
    const capabilities = result?.pillars.find((pillar) => pillar.key === "defined")?.capabilities;
    // The "missing" row carries no expert_plus or bench at all: null, not 0.
    expect(capabilities?.find((item) => item.capabilityKey === "missing")).toMatchObject({
      target: null,
      demand: null,
      mappedSupply: null,
      expertPlus: null,
      bench: null,
    });
    // A count of zero is under five: the row is withheld, so its target goes with it.
    expect(capabilities?.find((item) => item.capabilityKey === "zeros")).toMatchObject({
      target: null,
      demand: 0,
      mappedSupply: 0,
      expertPlus: 0,
      bench: 0,
    });
  });

  it("marks the pillars draft when draft rows exist outside the outcomes", () => {
    const result = buildReadinessPillars({
      outcomeRows: [{ capability_key: "k1", pillar_key: "defined" }],
      pillarRows: [],
      settingRows: [],
      draftRowCount: 2,
      skillRows: [],
    });
    expect(result?.draft).toBe(true);
  });

  it("rethrows pillar errors other than a missing table and rejects an unbounded slice", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(new BettyTableError("Tables is down"));
    await expect(fetchBettyReadinessPillars({ country: "SG", sector: "all" })).rejects.toThrow(
      "Tables is down",
    );
    vi.mocked(readBettyRows).mockRejectedValue(new BettyTableError("x has no column y"));
    expect(await fetchBettyReadinessPillars({ country: "SG", sector: "all" })).toBeNull();
    vi.mocked(readBettyRows).mockResolvedValue(Array.from({ length: 100 }, () => ({})));
    await expect(fetchBettyReadinessPillars({ country: "SG", sector: "all" })).rejects.toThrow(
      "exceeds Tables paging bound",
    );
    vi.mocked(readBettyRows).mockReset();
  });

  it("reads diagnostic rows with label and value fallbacks", () => {
    const rows = diagnosticChartRows({
      rows: [
        { label: "  ", x: "A", y: "B", value: 5 },
        { value: 3 },
        { name: "Named", percent: 40 },
        { label: 7, count: 2 },
        { label: "Zero" },
        { label: "Text", value: "abc" },
      ],
    });
    expect(rows).toEqual([
      { label: "A / B", value: 5 },
      { label: "", value: 3, fallbackIndex: 2 },
      { label: "Named", value: 40 },
      { label: "", value: 2, fallbackIndex: 4 },
    ]);
    expect(diagnosticChartRows({ rows: "nope" })).toEqual([]);
    expect(diagnosticChartRows({})).toEqual([]);
  });

  it("builds exploration groups with title, id and percent-only fallbacks", () => {
    const one = { label: "a", value: 1 };
    const groups = buildReadinessExploration({
      chartGroups: [
        {
          id: "g1",
          title: "Group one",
          description: "synthetic",
          charts: [
            {
              id: "c1",
              title: "Shares",
              rows: [
                { label: "a", percent: 10 },
                { label: "b", share: 20 },
              ],
            },
            { id: "c2", rows: [{ label: "a", percent: 10, count: 5 }] },
            { rows: [one] },
            { title: "Empty", rows: [] },
            { title: "Date field coverage", rows: [one] },
            { title: "No rows" },
          ],
        },
        { title: "No charts", charts: "nope" },
        { charts: [{ title: "Only", rows: [one] }] },
        { title: "Title only", charts: [{ title: "Only", rows: [one] }] },
      ],
    });
    expect(groups.map((group) => [group.id, group.title, group.description])).toEqual([
      ["g1", "Group one", "synthetic"],
      ["group-2", "", ""],
      ["Title only", "Title only", ""],
    ]);
    expect(groups[0]?.charts.map((chart) => [chart.id, chart.title, chart.percentOnly])).toEqual([
      ["c1", "Shares", true],
      ["c2", "c2", false],
      ["chart-3", "", false],
    ]);
    expect(groups[0]?.charts[2]?.fallbackTitleIndex).toBe(3);
  });

  it("picks the newest diagnostics source and accepts an object payload", async () => {
    const payload = {
      chartGroups: [{ id: "g", charts: [{ id: "c", rows: [{ label: "a", value: 1 }] }] }],
    };
    vi.mocked(readBettyRows).mockImplementation(async (name: string): Promise<BettyRow[]> => {
      if (name === "headcount_workbook_diagnostics")
        return [
          { source_file_id: "old", scope: "SG", payload: objectPayload({}) },
          { source_file_id: "new", scope: "SG", payload: objectPayload(payload) },
          { scope: "SG", payload: null },
        ];
      return [
        { source_file_id: "old", snapshot_date: "2026-10-01", ingested_at: "2026-10-01T00:00:00Z" },
        { source_file_id: "new", snapshot_date: "2026-11-01", ingested_at: "2026-11-01T00:00:00Z" },
        { source_file_id: "new", snapshot_date: "2026-11-01", ingested_at: "2026-11-02T00:00:00Z" },
        { snapshot_date: "2026-01-01" },
        { source_file_id: "old" },
        { source_file_id: "old" },
        { source_file_id: "new" },
      ];
    });
    const groups = await fetchBettyReadinessExploration({ country: "SG", sector: "all" });
    expect(groups.map((group) => group.id)).toEqual(["g"]);
    vi.mocked(readBettyRows).mockReset();
  });

  it("returns no exploration without a matching payload or table, and rethrows other errors", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([]);
    expect(await fetchBettyReadinessExploration({ country: "SG", sector: "all" })).toEqual([]);
    vi.mocked(readBettyRows).mockRejectedValue(new BettyTableError("x is not in AgenticOS Tables"));
    expect(await fetchBettyReadinessExploration({ country: "SG", sector: "all" })).toEqual([]);
    vi.mocked(readBettyRows).mockRejectedValue(new BettyTableError("Tables is down"));
    await expect(fetchBettyReadinessExploration({ country: "SG", sector: "all" })).rejects.toThrow(
      "Tables is down",
    );
    vi.mocked(readBettyRows).mockReset();
  });
});

describe("buildSkillsGapQuadrant withheld counts", () => {
  it("never ranks, plots or decides a capability whose supply or demand is under five", () => {
    const row = (key: string, demand: number, supply: number) => ({
      key,
      withheld: false,
      values: {
        capability_key: key,
        skill_name: key,
        market_demand: demand,
        mapped_supply: supply,
      },
    });
    const result = buildSkillsGapQuadrant([
      row("plotted", 100, 50),
      row("supply-four", 90, 4),
      row("demand-two", 2, 80),
      row("supply-zero", 70, 0),
    ]);
    expect(result.ranked.map((point) => point.capability)).toEqual(["plotted"]);
    expect(result.displayed.map((point) => point.capability)).toEqual(["plotted"]);
    expect(result.withheld).toBe(3);
    // Withheld capabilities do not move the maxima: the one plotted point indexes to 100.
    expect(result.displayed[0]).toMatchObject({ supplyIndex: 100, demandIndex: 100 });
  });
});

describe("withheld operands withhold every metric derived from them", () => {
  it("withholds readiness, target and gap of a rollup row whose demand or supply is under five", async () => {
    const { buildSkillsGapQuadrant, readinessNumber, readinessWithheld } =
      await import("./readiness");
    const make = (demand: number, supply: number) => ({
      key: `k-${demand}-${supply}`,
      withheld: false,
      values: {
        capability_key: "cap",
        skill_name: "Cap",
        market_demand: demand,
        mapped_supply: supply,
        readiness_score: 66,
        target_readiness_score: 85,
      },
    });
    const withheldRow = make(3, 40);
    for (const field of ["readiness_score", "target_readiness_score", "gap_to_target"])
      expect(readinessNumber(withheldRow, field)).toBeNull();
    expect(readinessWithheld(withheldRow, "readiness_score")).toBe(true);
    expect(readinessWithheld(make(40, 4), "target_readiness_score")).toBe(true);
    // A visible row keeps its figures.
    const visible = make(40, 40);
    expect(readinessNumber(visible, "readiness_score")).toBe(66);
    expect(readinessNumber(visible, "gap_to_target")).toBe(19);
    // The demand itself is not derived, so it is not withheld by this rule.
    expect(readinessWithheld(withheldRow, "market_demand")).toBe(false);
    expect(buildSkillsGapQuadrant([withheldRow]).ranked).toEqual([]);
  });

  it("states the pillar header and totals over fully visible rows only", async () => {
    const { buildReadinessPillars } = await import("./readiness");
    const result = buildReadinessPillars({
      outcomeRows: [
        {
          capability_key: "a",
          pillar_key: "p",
          readiness_score: 60,
          market_demand: 40,
          mapped_supply: 40,
          action: "Hire",
        },
        {
          capability_key: "b",
          pillar_key: "p",
          readiness_score: 10,
          market_demand: 2,
          mapped_supply: 40,
          action: "Train",
        },
        {
          capability_key: "c",
          pillar_key: "p",
          readiness_score: 90,
          market_demand: 40,
          mapped_supply: null,
          action: "On track",
        },
      ],
      pillarRows: [{ pillar_key: "p", label: "P", sort_order: 1 }],
      settingRows: [],
      draftRowCount: 0,
      skillRows: [],
    });
    const pillar = result?.pillars[0];
    expect(pillar?.averageReadiness).toBe(60);
    expect(pillar?.measuredCount).toBe(1);
    expect(result?.actionCounts.Train).toBe(0);
    expect(result?.actionCounts.Hire).toBe(1);
    expect(result?.actionCounts["On track"]).toBe(0);
    const withheld = pillar?.capabilities.find((cap) => cap.capabilityKey === "b");
    expect(withheld).toMatchObject({
      readiness: null,
      target: null,
      action: "Not assessed",
      reason: "",
    });
  });
});
