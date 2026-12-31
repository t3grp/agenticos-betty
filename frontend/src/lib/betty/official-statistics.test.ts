import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildFigures,
  buildVacancies,
  fetchOfficialStatistics,
  MAIN_INDUSTRIES,
  OFFICIAL_MAX_AGE,
  OFFICIAL_SOURCES,
} from "./official-statistics";
import { BettyTableError, type BettyRow } from "./tables-source";

const read = vi.hoisted(() => vi.fn());
vi.mock("./tables-source", async (original) => ({
  ...(await original<typeof import("./tables-source")>()),
  readBettyRows: read,
}));

const NOW = Date.parse("2026-12-31T00:00:00Z");
const [unemployment] = OFFICIAL_SOURCES.SG!;
/** Invented figures. */
const row = (indicator: string, period: string, value: string, extra: BettyRow = {}): BettyRow => ({
  indicator,
  period,
  value,
  dimensions: null,
  evidence_eligible: true,
  lineage_complete: true,
  withholding_reason: null,
  legal_status: "approved",
  source_permission: "approved",
  ...extra,
});
const TOTAL = "Total Unemployment Rate, (SA)";
const RESIDENT = "Resident Unemployment Rate, (SA)";
const industries = (period: string, count = 700) =>
  MAIN_INDUSTRIES.map((industry, index) =>
    row("job_vacancy", period, String(count + index), { dimensions: JSON.stringify({ industry }) }),
  );

beforeEach(() => read.mockReset());

describe("official figures", () => {
  it("orders quarters and keeps the period before the latest", () => {
    const { figures, missing } = buildFigures(unemployment!, [
      row(TOTAL, "20254Q", "1.9"),
      row(TOTAL, "20262Q", "2.1"),
      row(TOTAL, "20261Q", "2.0"),
    ]);
    expect(figures).toMatchObject([
      {
        key: "unemployment",
        value: 2.1,
        period: "20262Q",
        previous: { value: 2, period: "20261Q" },
      },
    ]);
    expect(missing).toEqual(["residentUnemployment"]);
  });

  it.each<BettyRow>([
    { evidence_eligible: false },
    { lineage_complete: false },
    { withholding_reason: "stale" },
    { legal_status: "pending" },
    { source_permission: "withheld" },
    { value: "" },
    { period: "2026 Jan" },
  ])("never replaces a newest figure that is not cleared with an older one: %o", (extra) => {
    const { figures, missing } = buildFigures(unemployment!, [
      row(RESIDENT, "20262Q", "2.9", extra),
      row(RESIDENT, "20261Q", "2.8"),
    ]);
    expect(figures).toEqual([]);
    expect(missing).toContain("residentUnemployment");
  });

  it("keeps the latest figure when only an older period is not cleared", () => {
    const { figures } = buildFigures(unemployment!, [
      row(TOTAL, "20262Q", "2.1"),
      row(TOTAL, "20261Q", "2.0", { evidence_eligible: false }),
      row(TOTAL, "20254Q", "1.9"),
    ]);
    expect(figures).toMatchObject([{ value: 2.1, previous: null }]);
  });

  it("drops a series with two values for one period", () => {
    const rows = [row(TOTAL, "20262Q", "2.1"), row(TOTAL, "20262Q", "3.1")];
    expect(buildFigures(unemployment!, rows).figures).toEqual([]);
  });
});

describe("vacancies", () => {
  it("ranks the main industries of the latest year without their parents or parts", () => {
    const extra = (industry: string) =>
      row("job_vacancy", "2025", "9000", { dimensions: JSON.stringify({ industry }) });
    const result = buildVacancies([
      ...industries("2025"),
      extra("services"),
      extra("retail trade"),
      ...industries("2024", 90_000),
    ]);
    expect(result?.period).toBe("2025");
    expect(result?.industries).toHaveLength(12);
    expect(result?.industries[0]).toEqual({ name: "others", count: 711 });
  });

  it("ignores a bad sub-industry or older year but not a bad main industry", () => {
    const bad = (industry: string, period: string) =>
      row("job_vacancy", period, "-", { dimensions: JSON.stringify({ industry }) });
    const year = industries("2025");
    expect(
      buildVacancies([...year, bad("retail trade", "2025"), bad("others", "2024")]),
    ).not.toBeNull();
    expect(buildVacancies([...year.slice(0, -1), bad("others", "2025")])).toBeNull();
  });

  it("shows nothing for an incomplete year", () => {
    expect(buildVacancies([...industries("2025").slice(1), ...industries("2024")])).toBeNull();
    expect(buildVacancies([])).toBeNull();
  });
});

describe("the active import", () => {
  const pointer = (extra: BettyRow = {}) => ({
    status: "active",
    content_revision: "content-1",
    exported_at: "2026-12-30T20:00:00Z",
    ...extra,
  });

  it("reads only the active revision and stops before the figures when there is none", async () => {
    read.mockResolvedValueOnce([pointer()]).mockResolvedValue([]);
    const result = await fetchOfficialStatistics("SG", NOW);
    expect(result).toMatchObject({ state: "ready", figures: [], vacancies: null });
    for (const [table, options] of read.mock.calls.slice(1)) {
      expect(table).toBe("bee_observations");
      expect(options.filters).toContainEqual({
        column: "content_revision",
        op: "eq",
        value: "content-1",
      });
    }
    read.mockReset().mockResolvedValue([]);
    expect(await fetchOfficialStatistics("SG", NOW)).toEqual({ state: "empty" });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("hides an expired import and reports an unreadable one", async () => {
    read.mockResolvedValue([pointer()]);
    const exported = Date.parse("2026-12-30T20:00:00Z");
    expect(await fetchOfficialStatistics("SG", exported + OFFICIAL_MAX_AGE)).toEqual({
      state: "stale",
    });
    expect(await fetchOfficialStatistics("SG", exported - 60_000)).toMatchObject({
      state: "ready",
    });
    expect(await fetchOfficialStatistics("SG", exported - 3_600_000)).toEqual({ state: "stale" });
    read.mockResolvedValue([pointer(), pointer()]);
    await expect(fetchOfficialStatistics("SG", NOW)).rejects.toThrow(BettyTableError);
    read.mockRejectedValueOnce(new BettyTableError("missing"));
    expect(await fetchOfficialStatistics("SG", NOW)).toEqual({ state: "empty" });
    read.mockRejectedValueOnce(new Error("network"));
    await expect(fetchOfficialStatistics("SG", NOW)).rejects.toThrow("network");
  });

  it("asks for nothing in a country without sources", async () => {
    expect(await fetchOfficialStatistics("ID", NOW)).toEqual({ state: "empty" });
    expect(read).not.toHaveBeenCalled();
  });
});
