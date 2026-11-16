import { beforeEach, describe, expect, it, vi } from "vitest";
import { LANDSCAPE_TABLE_FIXTURES } from "./landscape-fixtures";
import type { RecordQuery } from "@/types/tables";
import type { BettyRow } from "./tables-source";

const api = vi.hoisted(() => ({ listTables: vi.fn(), getTable: vi.fn(), queryRecords: vi.fn() }));
vi.mock("@/lib/tables-api", () => api);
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
    columns: [...new Set((tables[id] ?? []).flatMap(Object.keys))].map((label) => ({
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
  it("filters aggregates by both country and sector; country-only panels do not bleed into sector scopes", async () => {
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "TH", sector: "big" });
    expect(data.metrics.people).toBe(25);
    expect(data.panels.partner).toBeUndefined();
    expect(data.matrix).toEqual([]);
    expect(api.queryRecords).toHaveBeenCalledTimes(3);
    for (const [, query] of api.queryRecords.mock.calls) {
      expect(query.filters).toEqual([
        { column_id: "country_code", op: "eq", value: "TH" },
        { column_id: "sector", op: "eq", value: "big" },
      ]);
    }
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
