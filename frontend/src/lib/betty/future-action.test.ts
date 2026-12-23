import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildInterventions,
  buildPyramid,
  buildWatchlist,
  emptyAction,
  fetchBettyFutureAction,
  formatCount,
  FUTURE_ACTION_PANELS,
  FUTURE_SKILLS_LENSES,
  packedSlice,
  seaGateStatus,
} from "./future-action";
import { readBettyRows, type BettyRow } from "./tables-source";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

const SG = { country: "SG", sector: "all" } as const;
const packed = (view_id: string, slice_key: string, payload: unknown): BettyRow => ({
  view_id,
  slice_key,
  country_code: "SG",
  payload: JSON.stringify(payload),
});
const career = (label: string, current_count: number | null, extra: BettyRow = {}): BettyRow => ({
  country_code: "SG",
  sector_scope: "all",
  metric: "career",
  label,
  current_count,
  sort_order: 1,
  pooled: false,
  withheld: current_count === null,
  snapshot_at: "2026-10-01",
  scope_marker: false,
  ...extra,
});
const counts = (rows: { key: string; values: Record<string, unknown> }[]) =>
  Object.fromEntries(rows.map((row) => [row.key, row.values.count]));

beforeEach(() => vi.mocked(readBettyRows).mockReset());

describe("future and action registry", () => {
  it("maps every into-the-future panel to a gated or missing-producer state", () => {
    expect(FUTURE_ACTION_PANELS["into-the-future"].map((panel) => panel.status)).toEqual([
      "producer",
      "producer",
      "producer",
      "gated",
      "gated",
    ]);
  });
  it("lists the four source skill lenses and leaves the SEA gate unenforced", () => {
    expect([...FUTURE_SKILLS_LENSES]).toEqual(["lead", "ap27", "pipe", "soft"]);
    expect(seaGateStatus()).toEqual({
      enforced: false,
      feature: "dashboard-skills",
      country: "SEA",
      industry: "all",
    });
  });
});

describe("fetchBettyFutureAction scope", () => {
  it.each([
    ["into-the-future", SG],
    ["action", { country: "SG", sector: "hps" }],
  ] as const)("refuses %s for %o without a read", async (moduleId, scope) => {
    await expect(fetchBettyFutureAction(moduleId, scope)).resolves.toEqual(emptyAction());
    expect(readBettyRows).not.toHaveBeenCalled();
  });

  it("reads only the workforce shape for a country without the SG aggregates", async () => {
    const row = (label: string, count: number | null, snapshot = "2") => ({
      country_code: "TH",
      sector_scope: "all",
      slice_key: "currentPyramid",
      row_key: label,
      payload: JSON.stringify({ label, count }),
      withheld: count === null,
      snapshot_at: snapshot,
      scope_marker: false,
    });
    vi.mocked(readBettyRows).mockResolvedValueOnce([
      { ...row("__scope__", 0), slice_key: "__scope__", payload: "{}", scope_marker: true },
      row("Analyst", 60),
      row("MD", 12),
      row("Manager", null),
      row("Consultant", 900, "1"),
    ]);
    const data = await fetchBettyFutureAction("action", { country: "TH", sector: "all" });
    expect(readBettyRows).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readBettyRows).mock.calls[0]![0]).toBe("agg_planning_native");
    expect(data.available).toBe(false);
    expect(data.slices.watchlist).toEqual([]);
    expect(data.slices.pyramid.map((item) => [item.key, formatCount(item)])).toEqual([
      ["MD", "12"],
      ["Manager", null],
      ["Analyst", "60"],
    ]);
  });

  it("orders intervention levels by their number, with the pooled rest last", () => {
    const rows = buildInterventions([
      { management_level: "10-Analyst", learners: 40, hours: 100 },
      { management_level: "5-Lead", learners: 30, hours: 90 },
      { management_level: "6-Manager", learners: 3, hours: 9 },
      { management_level: "13-Associate", learners: 3, hours: 8 },
      { management_level: "9-Consultant", learners: 20, hours: 80 },
    ]);
    expect(rows.map((item) => item.key)).toEqual([
      "5-Lead",
      "9-Consultant",
      "10-Analyst",
      "__pooled__",
    ]);
  });

  it("reads the SG aggregates and suppresses small cells", async () => {
    vi.mocked(readBettyRows).mockImplementation(async (source) =>
      source === "agg_sg_planning"
        ? [
            packed("action_planning", "role_watchlist", [
              { priority: "Synthetic large", roles: 10, mean_aging_days: 21.4 },
              { priority: "Synthetic medium", roles: null, mean_aging_days: null },
              { priority: "Other (<5 each)", roles: 7, mean_aging_days: 12 },
            ]),
          ]
        : source === "agg_sg_skills_learning"
          ? [
              packed("learning", "agg_interventions_learning_by_level", [
                { management_level: "Analyst", learners: 40, hours: 1200 },
                { management_level: "Manager", learners: null, hours: null },
              ]),
            ]
          : [career("Analyst", 50), career("Partner", null)],
    );
    const data = await fetchBettyFutureAction("action", SG);
    expect(data.available).toBe(true);
    expect(counts(data.slices.watchlist)).toEqual({
      "Synthetic large": 10,
      "Synthetic medium": null,
      __pooled__: 7,
    });
    expect(formatCount(data.slices.watchlist[0]!, "aging")).toBe("21");
    expect(counts(data.slices.interventions)).toEqual({ Analyst: 40, Manager: null });
    expect(counts(data.slices.pyramid)).toEqual({ Analyst: 50, Partner: null });
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_sg_skills_learning",
      expect.objectContaining({
        filters: [
          { column: "view_id", op: "eq", value: "learning" },
          { column: "slice_key", op: "eq", value: "agg_interventions_learning_by_level" },
        ],
      }),
    );
  });

  it("stops at the Tables paging bound", async () => {
    vi.mocked(readBettyRows).mockImplementation(async (source) =>
      source === "agg_sg_landscape_career" ? Array.from({ length: 100 }, () => career("A", 9)) : [],
    );
    await expect(fetchBettyFutureAction("action", SG)).rejects.toThrow("paging bound");
  });
});

describe("small-cell suppression and pooling", () => {
  it("pools counts under 5 into Other and hides each small cell", () => {
    const rows = buildInterventions([
      { management_level: "Analyst", learners: 40, hours: 900 },
      { management_level: "Manager", learners: 3, hours: 30 },
      { management_level: "Director", learners: 2, hours: 20 },
    ]);
    expect(counts(rows)).toEqual({ Analyst: 40, __pooled__: 5 });
    expect(rows.find((row) => row.key === "__pooled__")!.values.hours).toBeNull();
    expect(JSON.stringify(rows)).not.toContain("Manager");
  });

  it("withholds a pool under 5 and the smallest visible cell", () => {
    const rows = buildPyramid([career("Analyst", 50), career("Manager", 9), career("Partner", 3)]);
    expect(counts(rows)).toEqual({ Analyst: 50, Manager: null, __pooled__: null });
    expect(rows.find((row) => row.key === "Manager")!.withheld).toBe(true);
  });

  it("merges a producer pool with a client pool, and withholds the sum when either is hidden", () => {
    const merged = buildWatchlist([
      { priority: "High", roles: 10, mean_aging_days: 20 },
      { priority: "Low", roles: 3, mean_aging_days: 9 },
      { priority: "Medium", roles: 4, mean_aging_days: 9 },
      { priority: "Other (<5 each)", roles: 7, mean_aging_days: 9 },
    ]);
    expect(counts(merged)).toEqual({ High: 10, __pooled__: 14 });
    expect(merged.find((row) => row.key === "__pooled__")!.values.aging).toBeNull();
    const hidden = buildWatchlist([
      { priority: "High", roles: 10, mean_aging_days: 20 },
      { priority: "Medium", roles: 2, mean_aging_days: 5 },
      { priority: "Other (<5 each)", roles: null, mean_aging_days: null },
    ]);
    expect(hidden.find((row) => row.key === "__pooled__")!.withheld).toBe(true);
  });

  it("keeps a lone producer pool and hides fields on withheld rows", () => {
    const rows = buildWatchlist([
      { priority: "High", roles: 10, mean_aging_days: 20 },
      { priority: "Medium", roles: null, mean_aging_days: 15 },
      { priority: "Other (<5 each)", roles: 6 },
    ]);
    expect(counts(rows)).toEqual({ High: 10, Medium: null, __pooled__: 6 });
    expect(rows.find((row) => row.key === "Medium")!.values.aging).toBeNull();
    expect(formatCount(rows[0]!)).toBe("10");
  });

  it("reads the newest career snapshot in sort order and keeps source pools", () => {
    const rows = buildPyramid([
      career("Manager", 9, { sort_order: 2 }),
      career("Analyst", 50, { sort_order: 1 }),
      career("Old", 70, { snapshot_at: "2025-01-01" }),
      career("Other (<5 each)", 6, { pooled: true }),
      career("marker", 0, { metric: "__scope__", scope_marker: true }),
    ]);
    expect(rows.map((row) => row.key)).toEqual(["Analyst", "Manager", "__pooled__"]);
  });
});

describe("packedSlice", () => {
  it("parses only the SG record of the asked slice", () => {
    expect(packedSlice([], "learning", "x")).toEqual([]);
    expect(packedSlice([{ ...packed("v", "s", []), country_code: "TH" }], "v", "s")).toEqual([]);
    expect(packedSlice([{ ...packed("v", "s", []), payload: 5 }], "v", "s")).toEqual([]);
    expect(packedSlice([packed("v", "s", [{ a: 1 }, null, 2])], "v", "s")).toEqual([{ a: 1 }]);
  });
});
