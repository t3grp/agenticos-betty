import { beforeEach, describe, expect, it, vi } from "vitest";
import { LANDSCAPE_MIX_FIXTURES, LANDSCAPE_TABLE_FIXTURES } from "./landscape-fixtures";
import { LANDSCAPE_NATIVE_TABLES } from "./landscape";
import type { RecordQuery } from "@/types/tables";
import type { BettyRow } from "./tables-source";

const api = vi.hoisted(() => ({ listTables: vi.fn(), getTable: vi.fn(), queryRecords: vi.fn() }));
vi.mock("@/lib/tables-api", () => api);
vi.mock("./people-disclosure", () => import("@/test-utils/people-disclosure-lifted"));
let tables: Record<string, BettyRow[]>;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  tables = structuredClone(LANDSCAPE_TABLE_FIXTURES);
  api.listTables.mockImplementation(async ({ search }: { search: string }) => ({
    items: [{ id: search.slice("Betty · ".length), name: search }],
  }));
  api.getTable.mockImplementation(async (id: string) => ({
    id,
    name: `Betty · ${id}`,
    columns: [
      ...new Set([
        ...(tables[id] ?? []).flatMap(Object.keys),
        ...Object.values(LANDSCAPE_NATIVE_TABLES)
          .filter((table) => table.name === id)
          .flatMap((table) => [...table.columns, "snapshot_at", "scope_marker"]),
      ]),
    ].map((label) => ({
      id: label,
      label,
    })),
  }));
  api.queryRecords.mockImplementation(async (id: string, query: RecordQuery) => ({
    items: (tables[id] ?? [])
      .filter((row) => query.filters?.every((filter) => row[filter.column_id] === filter.value))
      .slice(query.skip, (query.skip ?? 0) + (query.limit ?? 100))
      .map((values) => ({ values })),
  }));
});

describe("Landscape table reads", () => {
  it("filters aggregates by both country and sector; country-only diagnostics retain their explicit source scope", async () => {
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "TH", sector: "big" });
    expect(data.metrics.people).toBe(25);
    expect(data.panels.partner).toBeUndefined();
    expect(data.matrix).toEqual([]);
    expect(api.queryRecords).toHaveBeenCalledTimes(11);
    for (const [id, query] of api.queryRecords.mock.calls) {
      if (["source_files", "headcount_workbook_diagnostics"].includes(id)) continue;
      expect(query.filters[0]).toEqual({ column_id: "country_code", op: "eq", value: "TH" });
      expect(query.filters[1]).toEqual({
        column_id: id.startsWith("agg_sg_landscape_") ? "sector_scope" : "sector",
        op: "eq",
        value: id.endsWith("_content") || id.endsWith("_contractor") ? "all" : "big",
      });
    }
    expect(data.panels.career?.[0]?.count).toBe(25);
  });

  it("keeps null counts and shares hidden and uses country diagnostics", async () => {
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.metrics.job_postings).toBeNull();
    expect(data.panels.roleFamily?.[1]?.percent).toBeNull();
    expect(data.panels.partner?.[0]?.count).toBe(60);
    expect(data.panels.timeAtLevel?.[0]?.count).toBe(55);
    expect(data.structure.partial).toBe(true);
  });

  it("keeps another country's demographic mixes and withholds Singapore's empty snapshot", async () => {
    tables.dashboard_demographic_mix_rollup = ["SG", "TH"].map((country_code) => ({
      country_code,
      mix_type: "tenure",
      label: "0-2 years",
      count: 30,
      percent: 100,
      sort_order: 1,
    }));
    tables.agg_sg_landscape_career = [];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const thailand = await fetchBettyLandscapeFromTables({ country: "TH", sector: "all" });
    expect(thailand.panels.tenure).toEqual([{ label: "0-2 years", count: 30, percent: 100 }]);
    const singapore = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(singapore.panels.tenure).toEqual([]);
  });

  it("does not show the country's employee type mix as a picked cluster's", async () => {
    const workbook = tables.headcount_workbook_diagnostics![0]!;
    tables.headcount_workbook_diagnostics!.push({ ...workbook, scope: "TH" });
    tables.agg_sg_landscape_career = [];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const read = (sector: "all" | "hps") =>
      fetchBettyLandscapeFromTables({ country: "TH", sector });
    expect((await read("all")).panels.employeeType).toHaveLength(2);
    expect((await read("hps")).panels.employeeType).toEqual([]);
  });

  it("reads beyond one page rather than truncating a matrix", async () => {
    tables.dashboard_industry_heatmap_count_rollup = Array.from({ length: 101 }, (_, index) => ({
      country_code: "SG",
      level_label: "CL9",
      industry: `Synthetic ${index}`,
      count: 10,
    }));
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.matrix).toHaveLength(101);
    expect(api.queryRecords).toHaveBeenCalledWith(
      "dashboard_industry_heatmap_count_rollup",
      expect.objectContaining({ skip: 100 }),
    );
  });

  it("does not reuse an older country's diagnostic when the latest workbook has no matching scope", async () => {
    tables.source_files!.push({
      source_file_id: "new-source",
      source_family: "employee_headcount",
      snapshot_date: "2026-11-10",
      ingested_at: "2026-11-10T00:00:00Z",
    });
    tables.headcount_workbook_diagnostics!.push({
      source_file_id: "new-source",
      scope: "TH",
      payload: JSON.stringify({ chartGroups: [] }),
    });
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.panels.partner).toBeUndefined();
  });

  it("refuses duplicate scope aggregates and propagates failures", async () => {
    const composition = tables.agg_landscape_composition!;
    composition.push(composition[0]!);
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    await expect(fetchBettyLandscapeFromTables({ country: "SG", sector: "all" })).rejects.toThrow(
      "duplicate scope aggregates",
    );
    api.queryRecords.mockRejectedValue(new Error("read refused"));
    await expect(fetchBettyLandscapeFromTables({ country: "SG", sector: "all" })).rejects.toThrow(
      "read refused",
    );
  });
});

describe("live mix rollups", () => {
  beforeEach(() => {
    Object.assign(tables, structuredClone(LANDSCAPE_MIX_FIXTURES));
  });

  it("reads the three live rollups for a country scope", async () => {
    const { fetchLandscapeMixRollups, buildLandscapeMixPoints } =
      await import("./landscape-tables");
    const rows = await fetchLandscapeMixRollups({ country: "SG", sector: "all" });
    expect(rows.serviceLine).toHaveLength(2);
    expect(rows.workerType).toHaveLength(2);
    expect(rows.industryClusters).toHaveLength(2);
    const points = buildLandscapeMixPoints(rows, {
      hps: "Health & Public Service",
      mnc: "MNC",
      big: "BIG",
    });
    expect(points.serviceLine.map((point) => point.label)).toEqual([
      "Synthetic delivery",
      "Synthetic advisory",
    ]);
    expect(points.serviceLine[0]).toMatchObject({ count: 80, percent: 80 });
    expect(points.workerType.map((point) => point.label)).toEqual(["contingent", "employee"]);
    expect(points.industryClusters.map((point) => point.label)).toEqual([
      "Health & Public Service · Public Service Aligned",
      "MNC · Financial Services",
    ]);
  });

  it("reads nothing for a sector scope and tolerates an unimported rollup", async () => {
    const { fetchLandscapeMixRollups } = await import("./landscape-tables");
    expect(await fetchLandscapeMixRollups({ country: "SG", sector: "hps" })).toEqual({
      serviceLine: [],
      workerType: [],
      industryClusters: [],
    });
    delete tables.dashboard_worker_type_rollup;
    const rows = await fetchLandscapeMixRollups({ country: "SG", sector: "all" });
    expect(rows.workerType).toEqual([]);
    expect(rows.serviceLine).toHaveLength(2);
  });

  it("never reconstructs a share from a suppressed count", async () => {
    const { buildLandscapeMixPoints } = await import("./landscape-tables");
    const points = buildLandscapeMixPoints(
      {
        serviceLine: [
          { country_code: "SG", service_line: "Small", headcount: 4, share: 90, rank_order: 1 },
        ],
        workerType: [],
        industryClusters: [],
      },
      {},
    );
    expect(points.serviceLine[0]).toEqual(
      expect.objectContaining({ label: "Small", count: null, percent: null }),
    );
  });
});

describe("mix rollup edge cases", () => {
  beforeEach(() => {
    Object.assign(tables, structuredClone(LANDSCAPE_MIX_FIXTURES));
  });

  it("rejects a rollup that fills every Tables page", async () => {
    api.queryRecords.mockImplementation(async () => ({
      items: Array.from({ length: 100 }, () => ({ values: {} })),
    }));
    const { fetchLandscapeMixRollups } = await import("./landscape-tables");
    await expect(fetchLandscapeMixRollups({ country: "SG", sector: "all" })).rejects.toThrow(
      "Landscape rollup exceeds Tables paging bound",
    );
  });

  it("does not hide a rollup read failure", async () => {
    api.queryRecords.mockRejectedValue(new Error("read refused"));
    const { fetchLandscapeMixRollups } = await import("./landscape-tables");
    await expect(fetchLandscapeMixRollups({ country: "SG", sector: "all" })).rejects.toThrow(
      "read refused",
    );
  });

  it("orders ranked rows by rank, then headcount, and tolerates missing fields", async () => {
    const { buildLandscapeMixPoints } = await import("./landscape-tables");
    const points = buildLandscapeMixPoints(
      {
        serviceLine: [
          { service_line: "Low", headcount: 10 },
          { service_line: "High", headcount: 30 },
          { service_line: "Unranked" },
          { service_line: "Unranked too" },
          { headcount: 20, rank_order: "not-a-number" },
        ],
        workerType: [{ headcount: 7 }, { headcount: 8 }, { worker_type: "b", headcount: 9 }],
        industryClusters: [
          { leadership_cluster: "HPS - A - B", headcount: 9 },
          { headcount: 8 },
          { leadership_cluster: "XYZ", headcount: 7, rank_order: 0 },
          { leadership_cluster: "MNC", headcount: 6 },
        ],
      },
      { mnc: "MNC" },
    );
    expect(points.serviceLine.map((point) => point.label)).toEqual([
      "High",
      "",
      "Low",
      "Unranked",
      "Unranked too",
    ]);
    expect(points.workerType.map((point) => point.label)).toEqual(["", "", "b"]);
    expect(points.industryClusters.map((point) => point.label)).toEqual([
      "XYZ",
      "HPS · A - B",
      "",
      "MNC",
    ]);
  });

  it("names a cluster code without a sector label as the code itself", async () => {
    const { industryClusterLabel, mixRollupCount } = await import("./landscape-tables");
    expect(industryClusterLabel("HMPS - Public Service Aligned", {})).toBe(
      "HMPS · Public Service Aligned",
    );
    expect(industryClusterLabel("BIG", { big: "BIG" })).toBe("BIG");
    expect(mixRollupCount(12)).toBe(12);
    expect(mixRollupCount(2)).toBeNull();
    expect(mixRollupCount(undefined)).toBeNull();
  });
});
