import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildMarketData,
  buildScopedMarketData,
  fetchBettyMarket,
  marketNumber,
  marketWithheld,
} from "./market";
import { marketFixtureRows } from "./market-fixtures";
import { readBettyRows } from "./tables-source";
vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
beforeEach(() => vi.mocked(readBettyRows).mockReset());
describe("native market aggregate adapter", () => {
  it.each(["pipeline"] as const)(
    "reuses all Market panels and country comparisons for %s",
    async (moduleId) => {
      const rows = [...marketFixtureRows("market"), ...marketFixtureRows("market", "TH")];
      expect(buildScopedMarketData(rows, "SG", moduleId)).toEqual(
        buildScopedMarketData(rows, "SG", "market"),
      );
      vi.mocked(readBettyRows).mockResolvedValueOnce(marketFixtureRows("market").slice(0, 1));
      await fetchBettyMarket(moduleId, { country: "SG", sector: "all" });
      expect(readBettyRows).toHaveBeenCalledWith(
        "agg_market_native",
        expect.objectContaining({
          filters: [{ column: "sector_scope", op: "eq", value: "all" }],
          limit: 100,
          skip: 0,
        }),
      );
      vi.mocked(readBettyRows).mockClear();
      expect(await fetchBettyMarket(moduleId, { country: "SG", sector: "hps" })).toEqual({
        slices: {},
        snapshot: null,
      });
      expect(readBettyRows).not.toHaveBeenCalled();
    },
  );
  it("limits Clients reads and data to sector aggregates, excluding named companies", async () => {
    const rows = marketFixtureRows("market");
    const data = buildScopedMarketData(rows, "SG", "clients");
    expect(Object.keys(data.slices).sort()).toEqual([
      "companySectorSplit",
      "postingKpis",
      "sectorPulse",
    ]);
    expect(JSON.stringify(data)).not.toContain("Synthetic North");
    vi.mocked(readBettyRows).mockResolvedValueOnce(rows.slice(0, 1));
    await fetchBettyMarket("clients", { country: "SG", sector: "all" });
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_market_native",
      expect.objectContaining({
        filters: [
          { column: "sector_scope", op: "eq", value: "all" },
          {
            column: "slice_key",
            op: "in",
            value: ["__scope__", "postingKpis", "companySectorSplit", "sectorPulse"],
          },
        ],
      }),
    );
  });
  it("reads invented source fields and keeps countries separate", () => {
    const data = buildMarketData(
      [...marketFixtureRows("market"), ...marketFixtureRows("market", "TH")],
      "SG",
    );
    expect(data.slices.countryMetrics).toHaveLength(1);
    expect(data.slices.countryMetrics![0]!.values.employee_count).toBe(1240);
    expect(data.slices.__scope__).toBeUndefined();
  });
  it("uses an empty latest marker to discard deleted imported rows", () => {
    const rows = marketFixtureRows("market");
    rows.push({ ...rows[0]!, snapshot_at: "2026-11-17" });
    expect(buildMarketData(rows, "SG").slices).toEqual({});
  });
  it("honors per-cell suppression, preserves scores, zeros and signed changes", () => {
    const row = {
      key: "test",
      withheld: true,
      values: {
        people: 30,
        other: 4,
        score: 3.5,
        zero: 0,
        change: -25,
        _withheld_fields: ["hidden"],
      },
    };
    expect(marketNumber(row, "people", true)).toBe(30);
    expect(marketNumber(row, "other", true)).toBeNull();
    expect(marketNumber(row, "score")).toBe(3.5);
    expect(marketNumber(row, "zero", true)).toBe(0);
    expect(marketNumber(row, "change")).toBe(-25);
    expect(marketWithheld(row, "hidden")).toBe(true);
    expect(marketNumber({ ...row, values: { people: true } }, "people")).toBeNull();
    expect(marketNumber({ ...row, withheld: false, values: { people: "" } }, "people")).toBeNull();
    expect(
      marketNumber({ ...row, withheld: false, values: { people: "oops" } }, "people"),
    ).toBeNull();
  });
  it("fails visibly for malformed payloads", () => {
    const row = marketFixtureRows("market").find((row) => row.slice_key === "countryMetrics")!;
    expect(() => buildMarketData([{ ...row, payload: "[]" }], "SG")).toThrow();
  });
  it("refuses sector totals before any Tables read", async () => {
    expect(await fetchBettyMarket("market", { country: "SG", sector: "hps" })).toEqual({
      slices: {},
      snapshot: null,
    });
    expect(readBettyRows).not.toHaveBeenCalled();
  });
  it("reads Tables using bounded pages and original field labels", async () => {
    vi.mocked(readBettyRows).mockResolvedValue(marketFixtureRows("ddss-sea"));
    const data = await fetchBettyMarket("ddss-sea", { country: "SG", sector: "all" });
    expect(data.slices.totals![0]!.values.demand_roles).toBe(240);
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_ddss_native",
      expect.objectContaining({ limit: 100, skip: 0 }),
    );
  });
  it("preserves each peer snapshot when building live country review comparisons", async () => {
    const rows = [
      ...marketFixtureRows("market"),
      ...marketFixtureRows("market", "TH").map((row) => ({ ...row, snapshot_at: "2026-11-15" })),
    ];
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(rows.slice(0, 100))
      .mockResolvedValueOnce(rows.slice(100));
    const data = await fetchBettyMarket("market", { country: "SG", sector: "all" });
    expect(data.slices.glassdoorBenchmark).toHaveLength(4);
  });
  it("paginates completely and rejects over-bound slices", async () => {
    const row = marketFixtureRows("market").find((row) => row.slice_key === "countryMetrics")!;
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, i) => ({ ...row, row_key: String(i) })),
      )
      .mockResolvedValueOnce([]);
    expect(
      (await fetchBettyMarket("market", { country: "SG", sector: "all" })).slices.countryMetrics,
    ).toHaveLength(100);
    vi.mocked(readBettyRows).mockResolvedValue(Array(100).fill(row));
    await expect(fetchBettyMarket("market", { country: "SG", sector: "all" })).rejects.toThrow(
      "paging bound",
    );
  });
  it("aliases sentiment to talent sentiment when no all-reviews row exists", () => {
    const [base] = marketFixtureRows("market");
    const row = {
      ...base!,
      country_code: "SG",
      slice_key: "sentiment",
      row_key: "overall",
      payload: JSON.stringify({ score: 4 }),
    };
    const data = buildMarketData([row], "SG");
    expect(data.slices.talentSentiment).toBe(data.slices.sentiment);
  });
  it("uses the source weighted confidence and hides derived scores for incomplete cells", () => {
    const rows = marketFixtureRows("market");
    const data = buildMarketData(rows, "SG");
    expect(data.slices.signalConfidence![0]!.values.confidence_score).toBe(73);
    expect(data.slices.intelligenceDigest![0]!.values.suggested_action).toBe("prioritize");
    const incomplete = rows.map((row) =>
      row.slice_key === "sourceConfidence"
        ? {
            ...row,
            payload: JSON.stringify({
              posting_count: null,
              source_confidence: 0.8,
              _withheld_fields: ["posting_count"],
            }),
          }
        : row,
    );
    expect(buildMarketData(incomplete, "SG").slices.signalConfidence).toBeUndefined();
  });
  it("injects the envelope country without replacing global benchmark row countries", () => {
    const rows = marketFixtureRows("market");
    const data = buildMarketData(rows, "SG");
    expect(data.slices.sourceConfidence![0]!.values.country_code).toBe("SG");
    expect(data.slices.glassdoorGlobalBenchmark![0]!.values.country_code).toBe("AU");
  });
});
