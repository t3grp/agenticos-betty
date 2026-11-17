import { describe, expect, it, vi } from "vitest";
import {
  buildReadinessData,
  buildScopedReadinessData,
  fetchBettyReadiness,
  readinessNumber,
} from "./readiness";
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
