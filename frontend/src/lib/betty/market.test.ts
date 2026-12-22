import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildMarketData,
  buildScopedMarketData,
  emptyMarket,
  fetchBettyMarket,
  marketDepth,
  marketNumber,
  marketWithheld,
  type MarketRow,
} from "./market";
import { marketFixtureRows } from "./market-fixtures";
import { readBettyDdssMarket } from "@/lib/tables-api";
import { readBettyRows, type BettyRow } from "./tables-source";
vi.mock("@/lib/tables-api", () => ({ readBettyDdssMarket: vi.fn() }));
vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));
beforeEach(() => vi.mocked(readBettyRows).mockReset());
const SNAPSHOT = "2026-11-16T00:00:00Z";
function sliceRow(slice: string, rowKey: string, payload: Record<string, unknown>): BettyRow {
  return {
    country_code: "SG",
    sector_scope: "all",
    slice_key: slice,
    row_key: rowKey,
    payload: JSON.stringify(payload),
    withheld: false,
    snapshot_at: SNAPSHOT,
    scope_marker: false,
  };
}
function fixtureRow(slice: string): BettyRow {
  return marketFixtureRows("market").find((row) => row.slice_key === slice)!;
}
function digestSummary(rows: MarketRow[]) {
  return rows.map((row) => [row.key, row.values.suggested_action, row.values.confidence_score]);
}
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
  it("uses only the server projection for DDSS, including an empty response", async () => {
    const scope = { country: "SG", sector: "all" } as const;
    vi.mocked(readBettyDdssMarket)
      .mockResolvedValueOnce({
        rows: [{
          country_code: "SG", sector_scope: "all", slice_key: "totals", row_key: "totals",
          snapshot_at: SNAPSHOT, scope_marker: false, withheld: false, payload: { demand_roles: 240 },
        }],
      })
      .mockResolvedValueOnce({ rows: [] });
    const data = await fetchBettyMarket("ddss-sea", scope);
    expect(data.slices.totals![0]!.values.demand_roles).toBe(240);
    expect(await fetchBettyMarket("ddss-sea", scope)).toEqual(emptyMarket());
    expect(readBettyRows).not.toHaveBeenCalled();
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
      scope_marker: false,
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
  it("reads no snapshot for an empty country or a row without a snapshot marker", () => {
    expect(buildMarketData([], "SG")).toEqual({ slices: {}, snapshot: null });
    const row = { ...fixtureRow("countryMetrics"), snapshot_at: null };
    expect(buildMarketData([row], "SG")).toEqual({ slices: {}, snapshot: null });
  });
  it("refuses a payload that is not JSON text", () => {
    const row = { ...fixtureRow("countryMetrics"), payload: null };
    expect(() => buildMarketData([row], "SG")).toThrow();
  });
  it("builds no derived slices from a country that has only headcount metrics", () => {
    const data = buildMarketData([fixtureRow("countryMetrics")], "SG");
    expect(data.slices.glassdoorTenure).toBeUndefined();
    expect(data.slices.talentSentiment).toBeUndefined();
    expect(data.slices.sentimentSummaries).toBeUndefined();
    expect(data.slices.signalConfidence).toBeUndefined();
    expect(data.slices.intelligenceDigest).toBeUndefined();
  });
  it("publishes the Glassdoor overall row as talent sentiment without sentiment rows", () => {
    const allReviews = sliceRow("glassdoorSegments", "all", {
      segment: "all",
      overall_avg: 3.5,
      overall_count: 120,
    });
    const data = buildMarketData([allReviews], "SG");
    expect(data.slices.talentSentiment?.map((row) => row.key)).toEqual(["glassdoor-overall"]);
    expect(data.slices.talentSentiment?.[0]?.values._label_key).toBe("fields.overall_avg");
  });
  it("withholds a sentiment summary when its review count is suppressed", () => {
    const allReviews = sliceRow("glassdoorSegments", "all", {
      segment: "all",
      overall_avg: 3.5,
      senior_leadership_avg: 3.2,
      senior_leadership_count: 120,
      work_life_balance_avg: 3.4,
      work_life_balance_count: 120,
      _withheld_fields: ["senior_leadership_count"],
    });
    const summaries = buildMarketData([allReviews], "SG").slices.sentimentSummaries!;
    const withheld = (key: string) =>
      summaries.find((row) => row.key === key)?.values._withheld_fields;
    expect(withheld("senior_leadership")).toEqual(["score", "rating_count"]);
    expect(withheld("work_life_balance")).toEqual([]);
  });
  it("labels each sector in the digest by its count, source confidence and name", () => {
    const rows = [
      sliceRow("sourceConfidence", "job-board", { posting_count: 100, source_confidence: 0.8 }),
      sliceRow("sectorPulse", "technology", { priority_sector: "Technology", posting_count: 240 }),
      sliceRow("sectorPulse", "other", { priority_sector: "Other", posting_count: 50 }),
      sliceRow("sectorPulse", "not-mapped", {
        priority_sector: "  Not-Mapped ",
        posting_count: 30,
      }),
      sliceRow("sectorPulse", "blank", { posting_count: 60 }),
      sliceRow("sectorPulse", "energy", { priority_sector: "Energy", posting_count: 12 }),
      sliceRow("sectorPulse", "retail", { priority_sector: "Retail", posting_count: 7 }),
      sliceRow("sectorPulse", "media", { priority_sector: "Media", posting_count: 3 }),
      sliceRow("sectorPulse", "telecom", { priority_sector: "Telecom", posting_count: 0 }),
    ];
    const digest = buildMarketData(rows, "SG").slices.intelligenceDigest!;
    expect(digestSummary(digest)).toEqual([
      ["technology", "prioritize", 80],
      ["blank", "notRanked", 80],
      ["other", "notRanked", 80],
      ["not-mapped", "notRanked", 80],
      ["energy", "investigate", 80],
      ["retail", "watch", 80],
      ["media", "unavailable", 80],
      ["telecom", "hold", 80],
    ]);
  });
  it("validates sources before ranking when source confidence is below one half", () => {
    const rows = [
      sliceRow("sourceConfidence", "job-board", { posting_count: 100, source_confidence: 0.4 }),
      sliceRow("sectorPulse", "technology", { priority_sector: "Technology", posting_count: 240 }),
      sliceRow("sectorPulse", "energy", { priority_sector: "Energy", posting_count: 12 }),
      sliceRow("sectorPulse", "telecom", { priority_sector: "Telecom", posting_count: 0 }),
    ];
    const digest = buildMarketData(rows, "SG").slices.intelligenceDigest!;
    expect(digestSummary(digest)).toEqual([
      ["technology", "validateSources", 40],
      ["energy", "validateSources", 40],
      ["telecom", "hold", 40],
    ]);
  });
  it("ranks sectors by count alone when no source confidence is imported", () => {
    const rows = [
      sliceRow("sectorPulse", "technology", { priority_sector: "Technology", posting_count: 240 }),
      sliceRow("sectorPulse", "energy", { priority_sector: "Energy", posting_count: 12 }),
    ];
    const data = buildMarketData(rows, "SG");
    expect(digestSummary(data.slices.intelligenceDigest!)).toEqual([
      ["technology", "prioritize", null],
      ["energy", "investigate", null],
    ]);
    expect(data.slices.signalConfidence).toBeUndefined();
  });
  it("keeps the eight largest sectors in the digest", () => {
    const rows = Array.from({ length: 9 }, (_, index) =>
      sliceRow("sectorPulse", `sector-${index}`, {
        priority_sector: `Sector ${index}`,
        posting_count: 100 - index,
      }),
    );
    const digest = buildMarketData(rows, "SG").slices.intelligenceDigest!;
    expect(digest.map((row) => row.key)).toEqual(
      Array.from({ length: 8 }, (_, index) => `sector-${index}`),
    );
  });
  it("builds no digest from sector rows that carry no posting count", () => {
    const rows = [
      sliceRow("sectorPulse", "technology", {
        priority_sector: "Technology",
        market_momentum_score: 66.7,
      }),
    ];
    expect(buildMarketData(rows, "SG").slices.intelligenceDigest).toBeUndefined();
  });
  it("keeps the twelve largest global benchmarks that meet their minimum review count", () => {
    const globals = Array.from({ length: 13 }, (_, index) =>
      sliceRow("glassdoorGlobalBenchmark", `g${index}`, {
        review_count: 100 - index * 5,
        min_reviews: 30,
      }),
    ).reverse();
    const rows = [
      ...globals,
      sliceRow("glassdoorGlobalBenchmark", "thin", { review_count: 20, min_reviews: 30 }),
      sliceRow("glassdoorGlobalBenchmark", "withheld", { review_count: null, min_reviews: 30 }),
    ];
    const benchmark = buildScopedMarketData(rows, "SG", "market").slices.glassdoorBenchmark!;
    expect(benchmark.map((row) => row.key)).toEqual(
      Array.from({ length: 12 }, (_, index) => `global-g${index}`),
    );
    expect(benchmark[0]!.values.overall_count).toBe(100);
  });
  it("marks imported market depth present and unproduced depth pending", () => {
    const present = marketDepth(buildMarketData(marketFixtureRows("market"), "SG"));
    expect(present.filter((item) => item.status === "present").map((item) => item.id)).toEqual([
      "jobPostings",
      "glassdoorReviews",
      "talentFlowSentiment",
      "signalQuality",
      "dataGallery",
    ]);
    expect(present.filter((item) => item.status === "pending").map((item) => item.id)).toEqual([
      "sentimentWordCloud",
      "marketOutlook",
      "rawTables",
    ]);
    expect(marketDepth(emptyMarket()).every((item) => item.status === "pending")).toBe(true);
  });
});
