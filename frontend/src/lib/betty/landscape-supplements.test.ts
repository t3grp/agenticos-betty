import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordQuery } from "@/types/tables";
import {
  LANDSCAPE_COMPARISON_FIXTURES,
  LANDSCAPE_SNAPSHOT_FIXTURES,
  LANDSCAPE_TABLE_FIXTURES,
} from "./landscape-fixtures";
import { LANDSCAPE_NATIVE_TABLES } from "./landscape";
import type { BettyRow } from "./tables-source";

const api = vi.hoisted(() => ({ listTables: vi.fn(), getTable: vi.fn(), queryRecords: vi.fn() }));
vi.mock("@/lib/tables-api", () => api);
let tables: Record<string, BettyRow[]>;
const schemas: Record<string, string[]> = {
  source_files: [
    "source_file_id",
    "source_family",
    "snapshot_date",
    "ingested_at",
    "file_sha256",
    "raw_row_count",
  ],
  atp_hc_fact: [
    "country",
    "source_file_id",
    "org_unit_3",
    "metric_name",
    "management_level",
    "fy25",
    "fy26",
    "fy27",
  ],
  dashboard_role_family_comparison_rollup: [
    "country_code",
    "canonical_role_family_key",
    "canonical_role_family_name",
    "internal_supply",
    "external_demand",
  ],
  dashboard_headcount_derived_insight_rollup: [
    "country_key",
    "source_file_id",
    "section",
    "label",
    "count",
    "value",
    "percent",
    "sort_order",
    "row_order",
  ],
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  tables = structuredClone(LANDSCAPE_TABLE_FIXTURES);
  tables.source_files!.forEach((row) => {
    row.raw_row_count = 100;
    row.file_sha256 = "a".repeat(64);
  });
  api.listTables.mockImplementation(async ({ search }: { search: string }) => {
    const id = search.slice("Betty · ".length);
    return { items: id in tables ? [{ id, name: search }] : [] };
  });
  api.getTable.mockImplementation(async (id: string) => ({
    id,
    name: `Betty · ${id}`,
    columns: [
      ...new Set([
        ...(tables[id] ?? []).flatMap(Object.keys),
        ...(schemas[id] ?? []),
        ...Object.values(LANDSCAPE_NATIVE_TABLES)
          .filter((table) => table.name === id)
          .flatMap((table) => [...table.columns, "snapshot_at", "scope_marker"]),
      ]),
    ].map((label) => ({ id: label, label })),
  }));
  api.queryRecords.mockImplementation(async (id: string, query: RecordQuery) => ({
    items: (tables[id] ?? [])
      .filter((row) => query.filters?.every((filter) => row[filter.column_id] === filter.value))
      .slice(query.skip, (query.skip ?? 0) + (query.limit ?? 100))
      .map((values) => ({ values })),
  }));
});

function derived(
  source: string,
  section: string,
  label: string,
  count: number,
  percent: number,
  row: number,
): BettyRow {
  return {
    source_file_id: source,
    country_key: "SG",
    section,
    label,
    count,
    value: count,
    percent,
    sort_order: row,
    row_order: row,
  };
}

describe("Landscape country-only supplements", () => {
  it("uses the newest uploaded checksum-valid ATP with country facts and sums Ending FTE by level", async () => {
    tables.source_files!.push(
      {
        source_file_id: "older-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2027-01-01",
        ingested_at: "2026-10-01",
        file_sha256: "b".repeat(64),
        raw_row_count: 2,
      },
      {
        source_file_id: "latest-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2026-01-01",
        ingested_at: "2026-11-01",
        file_sha256: "c".repeat(64),
        raw_row_count: 3,
      },
      {
        source_file_id: "invalid-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2028-01-01",
        ingested_at: "2026-12-01",
        file_sha256: "invalid",
        raw_row_count: 1,
      },
    );
    const fact = {
      country: "SG",
      org_unit_3: "Service",
      metric_name: "Ending FTE",
      management_level: "5",
      fy25: 5,
      fy26: 2,
      fy27: 3,
    };
    tables.atp_hc_fact = [
      { ...fact, source_file_id: "older-atp", fy25: 99 },
      { ...fact, source_file_id: "latest-atp" },
      { ...fact, source_file_id: "latest-atp", org_unit_3: "Another", fy25: 6, fy26: 2, fy27: 7 },
      { ...fact, source_file_id: "latest-atp", org_unit_3: "Total", fy25: 99 },
      { ...fact, source_file_id: "latest-atp", management_level: "Total", fy25: 99 },
      { ...fact, source_file_id: "invalid-atp", fy25: 99 },
      { ...fact, source_file_id: "latest-atp", country: "TH", fy25: 99 },
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.atp).toEqual([{ label: "5", fy25: 11, fy26: null, fy27: 10 }]);
    expect(data.panels.career).not.toEqual([]);
  });

  it("orders ATP management levels numerically", async () => {
    tables.source_files!.push(
      {
        source_file_id: "older-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2027-01-01",
        ingested_at: "2026-10-01",
        file_sha256: "b".repeat(64),
        raw_row_count: 2,
      },
      {
        source_file_id: "latest-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2026-01-01",
        ingested_at: "2026-11-01",
        file_sha256: "c".repeat(64),
        raw_row_count: 3,
      },
      {
        source_file_id: "invalid-atp",
        source_family: "atp_hc_fact",
        snapshot_date: "2028-01-01",
        ingested_at: "2026-12-01",
        file_sha256: "invalid",
        raw_row_count: 1,
      },
    );
    const fact = {
      country: "SG",
      source_file_id: "latest-atp",
      org_unit_3: "Service",
      metric_name: "Ending FTE",
    };
    tables.atp_hc_fact = [
      { ...fact, management_level: "10", fy25: 4, fy26: 1, fy27: 2 },
      { ...fact, management_level: "5", fy25: 5, fy26: 2, fy27: 3 },
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.atp?.map((point) => point.label)).toEqual(["5", "10"]);
  });

  it("rejects a landscape slice that fills every Tables page", async () => {
    const page = { items: Array.from({ length: 100 }, () => ({ values: {} })) };
    api.queryRecords.mockResolvedValue(page);
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    await expect(fetchBettyLandscapeFromTables({ country: "SG", sector: "all" })).rejects.toThrow(
      "Aggregate slice exceeds Tables paging bound",
    );
  });

  it("uses canonical family counts, excludes unmapped families and never exposes a small paired count", async () => {
    tables.dashboard_role_family_comparison_rollup = [
      {
        country_code: "SG",
        canonical_role_family_key: "ENG",
        canonical_role_family_name: "Engineering",
        internal_supply: 4,
        external_demand: 6,
      },
      {
        country_code: "SG",
        canonical_role_family_key: "ENG",
        canonical_role_family_name: "Engineering",
        internal_supply: 6,
        external_demand: 7,
      },
      {
        country_code: "SG",
        canonical_role_family_key: "OTHER_UNCLASSIFIED",
        canonical_role_family_name: "Unmapped",
        internal_supply: 99,
        external_demand: 99,
      },
      {
        country_code: "SG",
        canonical_role_family_key: "SMALL",
        canonical_role_family_name: "Private small category",
        internal_supply: 4,
        external_demand: 8,
      },
      {
        country_code: "TH",
        canonical_role_family_key: "TH",
        canonical_role_family_name: "Foreign",
        internal_supply: 99,
        external_demand: 99,
      },
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.comparison).toEqual([{ label: "Engineering", supply: 10, demand: 13 }]);
  });

  it("selects headcount freshness by snapshot then ingestion and masks small counts and dependent percentages", async () => {
    tables.source_files!.push({
      source_file_id: "latest-headcount",
      source_family: "employee_headcount",
      snapshot_date: "2026-11-05",
      ingested_at: "2026-10-01",
      raw_row_count: 100,
    });
    tables.dashboard_headcount_derived_insight_rollup = [
      derived("synthetic-source", "lifecycle_signal", "Old signal", 99, 99, 1),
      derived("latest-headcount", "summary_signal", "Report headcount", 10, 100, 1),
      derived("latest-headcount", "lifecycle_signal", "Small fixed signal", 4, 40, 2),
      derived("latest-headcount", "lifecycle_signal", "Boundary five", 5, 50, 3),
      derived("latest-headcount", "lifecycle_signal", "Small complement", 9, 90, 4),
      derived("latest-headcount", "progression_pressure", "First band", 4, 40, 5),
      derived("latest-headcount", "progression_pressure", "Second band", 6, 60, 6),
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.panels.lifecycle).toEqual([
      { label: "Small fixed signal", count: null, percent: null },
      { label: "Boundary five", count: 5, percent: 50 },
      { label: "Small complement", count: null, percent: null },
    ]);
    expect(
      data.panels.timeAtLevel?.every((row) => row.count === null && row.percent === null),
    ).toBe(true);
  });

  it("does not reuse an older country rollup when the latest headcount workbook lacks that country", async () => {
    tables.source_files!.push({
      source_file_id: "latest-headcount",
      source_family: "employee_headcount",
      snapshot_date: "2026-11-05",
      ingested_at: "2026-11-05",
      raw_row_count: 100,
    });
    tables.dashboard_headcount_derived_insight_rollup = [
      derived("synthetic-source", "progression_pressure", "Old band", 55, 55, 1),
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.panels.lifecycle).toEqual([]);
    expect(data.panels.timeAtLevel).toEqual([]);
  });

  it("keeps all supplements country-only and tolerates optional tables that are not imported", async () => {
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const country = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(country.atp).toEqual([]);
    expect(country.comparison).toEqual([]);
    api.queryRecords.mockClear();
    const sector = await fetchBettyLandscapeFromTables({ country: "TH", sector: "big" });
    expect(sector.atp).toEqual([]);
    expect(sector.comparison).toEqual([]);
    expect(api.queryRecords.mock.calls.some(([id]) => id in schemas && id !== "source_files")).toBe(
      false,
    );
  });

  it("does not hide optional-table read failures", async () => {
    tables.atp_hc_fact = [];
    const read = api.queryRecords.getMockImplementation()!;
    api.queryRecords.mockImplementation(async (id, query) => {
      if (id === "atp_hc_fact") throw new Error("read refused");
      return read(id, query);
    });
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    await expect(fetchBettyLandscapeFromTables({ country: "SG", sector: "all" })).rejects.toThrow(
      "read refused",
    );
  });
});

describe("pyramid and diamond overlays", () => {
  it("normalises role family labels and keeps only families with supply and demand", async () => {
    const { buildPyramidOverlay, roleFamilyLabel } = await import("./landscape-supplements");
    expect(roleFamilyLabel("Data, Ai, And Analytics")).toBe("Data, AI, and Analytics");
    const overlay = buildPyramidOverlay([
      { label: "Synthetic Engineering", supply: 60, demand: 25 },
      { label: "Data, Ai, And Analytics", supply: 40, demand: 0 },
      { label: "Unmapped", supply: null, demand: 10 },
    ]);
    expect(overlay.rows.map((row) => row.role)).toEqual([
      "Synthetic Engineering",
      "Data, AI, and Analytics",
    ]);
    expect(overlay.hasDemand).toBe(true);
    expect(buildPyramidOverlay([{ label: "Only supply", supply: 10, demand: 0 }]).hasDemand).toBe(
      false,
    );
  });

  it("reports the mapped count and the change against the latest snapshot at least 7 days old", async () => {
    const { buildMappedRoleFamilies, formatMappedChange } = await import("./landscape-supplements");
    expect(formatMappedChange(2, "2026-10-20")).toEqual({ amount: "+2", date: "20 Oct" });
    expect(formatMappedChange(-3, "2026-10-20")).toEqual({ amount: "−3", date: "20 Oct" });
    expect(formatMappedChange(0, "2026-10-20")).toEqual({ amount: "±0", date: "20 Oct" });
    // The change is withheld while the live count (supply of at least 5) and the snapshot
    // (supply above 0) differ in definition. Expected change: null, whatever the snapshots hold.
    const mapped = buildMappedRoleFamilies(12, LANDSCAPE_SNAPSHOT_FIXTURES);
    expect(mapped).toEqual({ count: 12, change: null });
    expect(buildMappedRoleFamilies(1, LANDSCAPE_SNAPSHOT_FIXTURES.slice(0, 1)).change).toBeNull();
  });

  it("computes the week-on-week mapped change when the definitions match, behind the gate", async () => {
    // MAPPED_CHANGE_COMPARABLE is false, so the shipped gate withholds the change: the public
    // path returns no change. The computation is tested directly, so it is covered without
    // flipping the flag. Expected values are the arithmetic: 12 - 10 = +2, 15 - 10 = +5.
    const { buildMappedRoleFamilies, weekOnWeekMapped } = await import("./landscape-supplements");
    const snapshots = [
      { snapshot_date: "2026-11-01", mapped_role_family_count: 14 },
      { snapshot_date: "2026-10-20", mapped_role_family_count: 10 },
      { snapshot_date: "2026-10-30", mapped_role_family_count: 99 },
    ];
    expect(buildMappedRoleFamilies(12, snapshots).change).toBeNull();
    expect(weekOnWeekMapped(12, snapshots)).toEqual({ amount: "+2", date: "20 Oct" });
    expect(weekOnWeekMapped(15, snapshots)).toEqual({ amount: "+5", date: "20 Oct" });
    // Only snapshots within 7 days of the newest: no prior, so no change.
    expect(weekOnWeekMapped(12, [snapshots[0] as BettyRow, snapshots[2] as BettyRow])).toBeNull();
    // No count, or no usable snapshot: no change.
    expect(weekOnWeekMapped(null, snapshots)).toBeNull();
    expect(weekOnWeekMapped(12, [])).toBeNull();
  });

  it("reads mapping snapshots for the country and tolerates an unimported table", async () => {
    tables.role_family_mapping_snapshot = structuredClone(LANDSCAPE_SNAPSHOT_FIXTURES);
    const { fetchLandscapeSnapshots } = await import("./landscape-supplements");
    const rows = await fetchLandscapeSnapshots("SG");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.snapshot_date).toBe("2026-11-01");
    delete tables.role_family_mapping_snapshot;
    expect(await fetchLandscapeSnapshots("SG")).toEqual([]);
  });

  it("states unclassified diamond categories instead of ranking them", async () => {
    const { buildDiamondOverlay, isUnknownCategory } = await import("./landscape-supplements");
    expect(isUnknownCategory("Not provided")).toBe(true);
    expect(isUnknownCategory("Diamond clients")).toBe(false);
    const overlay = buildDiamondOverlay([
      { label: "Diamond clients", count: 600, percent: 60 },
      { label: "Not provided", count: 400, percent: 40 },
    ]);
    expect(overlay.rows.map((row) => row.label)).toEqual(["Diamond clients"]);
    // Percent, not headcount: 40, not 400.
    expect(overlay.unknownTotal).toBe(40);
  });

  it("withholds the unknown total when any unclassified share is not available", async () => {
    const { buildDiamondOverlay } = await import("./landscape-supplements");
    const overlay = buildDiamondOverlay([
      { label: "Diamond clients", count: 600, percent: 60 },
      { label: "Not provided", count: 400, percent: 40 },
      // The 100 is visible but its share is not: 40% would understate the total.
      { label: "Unspecified", count: 100, percent: null },
    ]);
    expect(overlay.rows.map((row) => row.label)).toEqual(["Diamond clients"]);
    expect(overlay.unknownTotal).toBeNull();
  });

  it("withholds the unknown total when a known category is suppressed and an unknown total is present", async () => {
    const { buildDiamondOverlay } = await import("./landscape-supplements");
    const overlay = buildDiamondOverlay([
      { label: "Diamond clients", count: 600, percent: 60 },
      // Under five: as landscapeCount delivers it, the count is masked (null) and so is the share.
      { label: "Diamond partners", count: null, percent: null },
      { label: "Not provided", count: 400, percent: 40 },
    ]);
    expect(overlay.rows.map((row) => row.label)).toEqual(["Diamond clients", "Diamond partners"]);
    expect(overlay.rows.find((row) => row.label === "Diamond partners")?.count).toBeNull();
    // The unknown share (40) is present, but the suppressed category's share sits inside the 100%.
    expect(overlay.unknownTotal).toBeNull();
  });

  it("has a zero unknown total when no category is unclassified", async () => {
    const { buildDiamondOverlay } = await import("./landscape-supplements");
    const overlay = buildDiamondOverlay([{ label: "Diamond clients", count: 600, percent: 60 }]);
    expect(overlay.unknownTotal).toBe(0);
  });

  it("builds the pyramid overlay from the comparison rollup rows", async () => {
    tables.dashboard_role_family_comparison_rollup = structuredClone(LANDSCAPE_COMPARISON_FIXTURES);
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const { buildPyramidOverlay } = await import("./landscape-supplements");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.comparison).toHaveLength(2);
    const overlay = buildPyramidOverlay(data.comparison);
    expect(overlay.rows.map((row) => row.role)).toEqual([
      "Synthetic Engineering",
      "Data, AI, and Analytics",
    ]);
    expect(overlay.hasDemand).toBe(true);
  });

  it("counts every mapped family, not only the eight ranked comparison rows", async () => {
    const families = Array.from({ length: 10 }, (_, index) => ({
      country_code: "SG",
      canonical_role_family_key: `synthetic-family-${index}`,
      canonical_role_family_name: `Synthetic family ${index}`,
      internal_supply: 20 + index,
      external_demand: 10 + index,
    }));
    tables.dashboard_role_family_comparison_rollup = [
      ...families,
      // Mapped headcount with no market demand is a mapped family, but not a ranked row.
      {
        country_code: "SG",
        canonical_role_family_key: "synthetic-no-demand",
        canonical_role_family_name: "Synthetic no demand",
        internal_supply: 12,
        external_demand: null,
      },
      // A family whose internal headcount is withheld is not counted, whatever its demand.
      {
        country_code: "SG",
        canonical_role_family_key: "synthetic-withheld",
        canonical_role_family_name: "Synthetic withheld",
        internal_supply: null,
        external_demand: 30,
      },
      // Below the visibility floor, and the unclassified bucket, are not mapped families.
      {
        country_code: "SG",
        canonical_role_family_key: "synthetic-tiny",
        canonical_role_family_name: "Synthetic tiny",
        internal_supply: 3,
        external_demand: 9,
      },
      {
        country_code: "SG",
        canonical_role_family_key: "OTHER_UNCLASSIFIED",
        canonical_role_family_name: "Other",
        internal_supply: 50,
        external_demand: 50,
      },
    ];
    const { fetchBettyLandscapeFromTables } = await import("./tables-source");
    const { buildMappedRoleFamilies } = await import("./landscape-supplements");
    const data = await fetchBettyLandscapeFromTables({ country: "SG", sector: "all" });
    expect(data.comparison).toHaveLength(8);
    expect(data.mappedRoleFamilies).toBe(11);
    // Supply of 3 (the tiny family) is below the floor, so it neither counts nor moves the
    // change; the change itself is withheld until the definitions match (MAPPED_CHANGE_COMPARABLE).
    const mapped = buildMappedRoleFamilies(data.mappedRoleFamilies, LANDSCAPE_SNAPSHOT_FIXTURES);
    expect(mapped).toEqual({ count: 11, change: null });
  });

  it("withholds the change when a family of 1 to 4 people would make it a false fall", async () => {
    const { buildMappedRoleFamilies } = await import("./landscape-supplements");
    const snapshots = [
      { snapshot_date: "2026-11-01", mapped_role_family_count: 10 },
      { snapshot_date: "2026-10-20", mapped_role_family_count: 10 },
    ];
    // Live: 10 families at supply of 5 or more. The snapshot counted 10 at supply above 0, so
    // an unfloored comparison would read a change of 0; a family of 1 to 4 people is not in
    // the live count at all, so no change is shown rather than a number on mixed definitions.
    expect(buildMappedRoleFamilies(10, snapshots)).toEqual({ count: 10, change: null });
  });
});

describe("landscape supplement edge cases", () => {
  it("refuses a mapped-change label with no usable delta or date", async () => {
    const { formatMappedChange } = await import("./landscape-supplements");
    expect(formatMappedChange(Number.NaN, "2026-10-20")).toBeNull();
    expect(formatMappedChange(1, "")).toBeNull();
    expect(formatMappedChange(1, undefined as unknown as string)).toBeNull();
    expect(formatMappedChange(1, "not-a-date")).toEqual({ amount: "+1", date: "not-a-date" });
  });

  it("skips snapshots without a valid date or mapped count and hides the change without a count", async () => {
    const { buildMappedRoleFamilies } = await import("./landscape-supplements");
    const usable = [
      { snapshot_date: "2026-11-01", mapped_role_family_count: 8 },
      { snapshot_date: "2026-10-20", mapped_role_family_count: 6 },
    ];
    expect(
      buildMappedRoleFamilies(1, [
        { snapshot_date: null, mapped_role_family_count: 9 },
        { snapshot_date: "20 Oct", mapped_role_family_count: 9 },
        { snapshot_date: "2026-10-01", mapped_role_family_count: null },
        ...usable,
      ]),
    ).toEqual({ count: 1, change: null });
    expect(buildMappedRoleFamilies(1, [])).toEqual({ count: 1, change: null });
    expect(buildMappedRoleFamilies(null, usable)).toEqual({ count: null, change: null });
  });

  it("returns no snapshots when the snapshot table is not imported", async () => {
    delete tables.role_family_mapping_snapshot;
    const { fetchLandscapeSnapshots } = await import("./landscape-supplements");
    expect(await fetchLandscapeSnapshots("SG")).toEqual([]);
  });

  it("does not hide a snapshot read failure", async () => {
    tables.role_family_mapping_snapshot = structuredClone(LANDSCAPE_SNAPSHOT_FIXTURES);
    api.queryRecords.mockRejectedValue(new Error("read refused"));
    const { fetchLandscapeSnapshots } = await import("./landscape-supplements");
    await expect(fetchLandscapeSnapshots("SG")).rejects.toThrow("read refused");
  });

  it("rejects a snapshot read that fills every Tables page", async () => {
    tables.role_family_mapping_snapshot = structuredClone(LANDSCAPE_SNAPSHOT_FIXTURES);
    api.queryRecords.mockImplementation(async () => ({
      items: Array.from({ length: 100 }, () => ({ values: {} })),
    }));
    const { fetchLandscapeSnapshots } = await import("./landscape-supplements");
    await expect(fetchLandscapeSnapshots("SG")).rejects.toThrow(
      "Landscape snapshot exceeds Tables paging bound",
    );
  });
});
