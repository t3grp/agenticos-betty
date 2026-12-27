import { describe, expect, it, vi } from "vitest";

import {
  fetchBettySettingsDataSources,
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
  it("reads the imported source_files columns and never the withheld row count", () => {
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
    });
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
    expect(readBettyRows.mock.lastCall?.[1].columns).not.toContain("raw_row_count");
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
