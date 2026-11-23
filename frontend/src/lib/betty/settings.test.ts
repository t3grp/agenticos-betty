import { describe, expect, it, vi } from "vitest";

import {
  fetchBettySettingsDataQuality,
  fetchBettySettingsDataSources,
  parseDataQualityRow,
  parseDataSourceRow,
  resolveSettingsTab,
  visibleSettingsTabs,
} from "./settings";

const readBettyRows = vi.hoisted(() => vi.fn());
vi.mock("./tables-source", () => ({ readBettyRows }));

describe("visibleSettingsTabs", () => {
  it("shows the five non-admin tabs to every Betty viewer", () => {
    expect(visibleSettingsTabs(false)).toEqual([
      "general",
      "data-sources",
      "knowledge-base",
      "missing-data",
      "data-discrepancies",
    ]);
  });

  it("adds the six admin tabs for app admins", () => {
    expect(visibleSettingsTabs(true)).toEqual([
      "general",
      "data-sources",
      "knowledge-base",
      "invitations",
      "missing-data",
      "data-discrepancies",
      "backups",
      "bee-runs",
      "ai-usage",
      "ask-betty-feedback",
      "component-comments",
    ]);
  });
});

describe("resolveSettingsTab", () => {
  it("keeps a visible requested tab and falls back to the first visible tab", () => {
    expect(resolveSettingsTab("data-sources", ["general", "data-sources"])).toBe("data-sources");
    expect(resolveSettingsTab("backups", ["general", "data-sources"])).toBe("general");
    expect(resolveSettingsTab(null, ["general"])).toBe("general");
  });
});

describe("parseDataSourceRow", () => {
  it("reads the imported source_files columns and tolerates missing numbers", () => {
    expect(
      parseDataSourceRow({
        source_file_id: "f1",
        source_family: "employee_headcount",
        snapshot_date: "2026-01-31",
        ingested_at: "2026-02-01T00:00:00Z",
        file_sha256: "abc123",
        raw_row_count: 42,
      }),
    ).toEqual({
      sourceFileId: "f1",
      sourceFamily: "employee_headcount",
      snapshotDate: "2026-01-31",
      ingestedAt: "2026-02-01T00:00:00Z",
      fileSha256: "abc123",
      rawRowCount: 42,
    });
    expect(parseDataSourceRow({ raw_row_count: "not-a-number" }).rawRowCount).toBeNull();
  });
});

describe("parseDataQualityRow", () => {
  it("reads the aggregate columns and keeps a recognised status", () => {
    expect(
      parseDataQualityRow({
        source_family: "employee_headcount",
        raw_row_count: 100,
        finding_count: 2,
        quality_status: "warn",
      }),
    ).toEqual({
      sourceFamily: "employee_headcount",
      rawRowCount: 100,
      findingCount: 2,
      qualityStatus: "warn",
    });
  });

  it.each(["pass", "warn", "fail"] as const)("keeps the recognised status %s", (status) => {
    expect(parseDataQualityRow({ quality_status: status }).qualityStatus).toBe(status);
  });

  it("shows a missing status as unknown, never as pass", () => {
    expect(parseDataQualityRow({ source_family: "payroll" }).qualityStatus).toBe("unknown");
  });

  it.each(["unknown", "", "PASS", "passed"])("shows the status %j as unknown", (status) => {
    expect(parseDataQualityRow({ quality_status: status }).qualityStatus).toBe("unknown");
  });
});

describe("fetchBettySettingsDataSources", () => {
  it("pages the source_files table and asks for the newest snapshot first", async () => {
    readBettyRows.mockResolvedValueOnce([
      { source_file_id: "f2", source_family: "b", snapshot_date: "2026-02-01" },
      { source_file_id: "f1", source_family: "a", snapshot_date: "2026-01-01" },
    ]);
    const rows = await fetchBettySettingsDataSources();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.sourceFileId).toBe("f2");
    expect(readBettyRows).toHaveBeenCalledWith(
      "source_files",
      expect.objectContaining({
        sort: { column: "snapshot_date", direction: "desc" },
        limit: 100,
        skip: 0,
      }),
    );
  });

  it("accepts exactly 1,000 rows and rejects 1,001", async () => {
    const fullPage = Array.from({ length: 100 }, (_, i) => ({
      source_file_id: `f${i}`,
      source_family: "a",
      snapshot_date: "2026-01-01",
    }));
    for (let page = 0; page < 10; page += 1) readBettyRows.mockResolvedValueOnce(fullPage);
    readBettyRows.mockResolvedValueOnce([]);
    const rows = await fetchBettySettingsDataSources();
    expect(rows).toHaveLength(1_000);
    expect(readBettyRows).toHaveBeenLastCalledWith(
      "source_files",
      expect.objectContaining({ limit: 100, skip: 1_000 }),
    );

    readBettyRows.mockReset();
    for (let page = 0; page < 10; page += 1) readBettyRows.mockResolvedValueOnce(fullPage);
    readBettyRows.mockResolvedValueOnce([
      { source_file_id: "f1000", source_family: "a", snapshot_date: "2026-01-01" },
    ]);
    await expect(fetchBettySettingsDataSources()).rejects.toThrow(
      "exceeds the Settings paging bound",
    );
  });

  it("refuses a table still full at the bound instead of truncating it", async () => {
    readBettyRows.mockReset();
    const fullPage = Array.from({ length: 100 }, (_, i) => ({
      source_file_id: `f${i}`,
      source_family: "a",
      snapshot_date: "2026-01-01",
    }));
    for (let page = 0; page < 11; page += 1) readBettyRows.mockResolvedValueOnce(fullPage);
    await expect(fetchBettySettingsDataSources()).rejects.toThrow(
      "exceeds the Settings paging bound",
    );
    expect(readBettyRows).toHaveBeenCalledTimes(11);
  });
});

describe("fetchBettySettingsDataQuality", () => {
  it("reads the per-family aggregate, one row per source family", async () => {
    readBettyRows.mockResolvedValueOnce([
      {
        source_family: "employee_headcount",
        raw_row_count: 100,
        finding_count: 0,
        quality_status: "pass",
      },
    ]);
    const rows = await fetchBettySettingsDataQuality();
    expect(rows).toEqual([
      {
        sourceFamily: "employee_headcount",
        rawRowCount: 100,
        findingCount: 0,
        qualityStatus: "pass",
      },
    ]);
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_data_quality_by_source_family",
      expect.objectContaining({ limit: 100 }),
    );
  });
});
