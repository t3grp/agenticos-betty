import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordQuery } from "@/types/tables";
import { BETTY_MODULE_IDS } from "./modules";
import {
  isReleasedBettySlice,
  isReleasedBettyTable,
  isWithheldBettyModule,
  PeopleDisclosureError,
  releasedSlices,
} from "./people-disclosure";

const api = vi.hoisted(() => ({
  listTables: vi.fn(),
  getTable: vi.fn(),
  queryRecords: vi.fn(),
  readBettyDdssMarket: vi.fn(),
}));
vi.mock("@/lib/tables-api", () => api);

const COLUMNS = [
  "country_code",
  "sector_scope",
  "slice_key",
  "row_key",
  "payload",
  "withheld",
  "snapshot_at",
  "scope_marker",
];
const SG = { country: "SG", sector: "all" } as const;

/** Serves rows the way Tables does, so a slice that is not asked for is not returned. */
function serve(rows: Record<string, unknown>[]) {
  api.listTables.mockImplementation(async ({ search }: { search: string }) => ({
    items: [{ id: search, name: search, archived_at: null }],
  }));
  api.getTable.mockImplementation(async (id: string) => ({
    id,
    name: id,
    columns: COLUMNS.map((label) => ({ id: label, label })),
  }));
  api.queryRecords.mockImplementation(async (_id: string, query: RecordQuery) => ({
    items: rows
      .filter((row) =>
        (query.filters ?? []).every(({ column_id, op, value }) =>
          op === "in"
            ? (value as string[]).includes(String(row[column_id]))
            : row[column_id] === value,
        ),
      )
      .map((values) => ({ values })),
  }));
}
const row = (
  slice: string,
  payload: Record<string, unknown>,
  country = "SG",
  key = `${slice}-${JSON.stringify(payload)}`,
) => ({
  country_code: country,
  sector_scope: "all",
  slice_key: slice,
  row_key: key,
  payload,
  withheld: false,
  snapshot_at: "2026-12-01T00:00:00Z",
  scope_marker: false,
});

beforeEach(() => vi.clearAllMocks());

describe("people disclosure policy", () => {
  it("withholds the pages betty-next withholds, and no other", () => {
    expect(BETTY_MODULE_IDS.filter(isWithheldBettyModule)).toEqual([
      "exec",
      "landscape",
      "readiness",
      "skills-gap",
      "reskilling",
      "automation",
      "jtbd",
      "insights-to-be-tested",
      "action",
      "internal",
    ]);
  });

  it.each([
    "agg_planning_native",
    "agg_readiness_native",
    "agg_sg_landscape_career",
    "agg_internal_native",
    "agg_data_quality_by_source_family",
    "dashboard_workforce_scope_rollup",
    "dashboard_demographic_mix_rollup",
    "insight_card_stream",
    "a_table_imported_tomorrow",
    "constructor",
  ])("refuses %s before anything is requested", async (table) => {
    const { readBettyRows } = await import("./tables-source");
    await expect(readBettyRows(table, { columns: ["country_code"], limit: 1 })).rejects.toThrow(
      PeopleDisclosureError,
    );
    expect(isReleasedBettyTable(table)).toBe(false);
    expect(api.listTables).not.toHaveBeenCalled();
    expect(api.queryRecords).not.toHaveBeenCalled();
  });

  it("refuses a source file's row count and allows the rest of the catalogue", () => {
    expect(() => releasedSlices("source_files", ["source_family", "raw_row_count"])).toThrow(
      "source_files.raw_row_count",
    );
    expect(releasedSlices("source_files", ["source_family"])).toBeNull();
  });

  it("keeps public postings and drops every people slice of the market table", async () => {
    serve([
      row("postingKpis", { posting_count: 700 }),
      row("countryMetrics", { employee_count: 900 }),
      row("talentFlow", { company_name: "Synthetic Co", flow_count: 30 }),
      row("glassdoorSegments", { segment: "all", review_count: 80 }),
      row("sentiment", { metric_value: 0.4 }),
      row("sectorReviewSignals", { review_required_count: 12 }),
    ]);
    const { fetchBettyMarket } = await import("./market");
    const data = await fetchBettyMarket("market", SG);
    expect(data.slices.postingKpis).toHaveLength(1);
    expect(Object.entries(data.slices).filter(([, rows]) => rows.length > 0)).toHaveLength(1);
  });

  it("keeps open roles and drops candidate pipeline counts from the demand table", async () => {
    // DDSS reads the server projection, never the demand table itself; even a projection
    // that carried the withheld slices would have them dropped before rendering.
    api.readBettyDdssMarket.mockResolvedValue({
      rows: [
        row("totals", { demand_roles: 120 }),
        row("clusterGap", { open_roles: 120, with_pipeline: 40 }),
        row("statusCounts", { stage: "Proposed", role_count: 40 }),
      ],
    });
    const { fetchBettyMarket } = await import("./market");
    expect(Object.keys((await fetchBettyMarket("ddss-sea", SG)).slices)).toEqual(["totals"]);
    expect(api.listTables).not.toHaveBeenCalled();
    expect(api.queryRecords).not.toHaveBeenCalled();
  });

  it("reads no headcount, peer or snapshot date for the synthesis report", async () => {
    serve([
      row("headcount", { count: 900 }, "SG", "employees"),
      row("headcount", { count: 400 }, "TH", "employees"),
      row("marketDemand", { count: 700 }, "SG", "postings"),
      row("freshness", { latest_snapshot_date: "2026-11-30" }, "SG", "latest"),
    ]);
    const { fetchBettySynthesis } = await import("./synthesis");
    const text = JSON.stringify(await fetchBettySynthesis("SG"));
    expect(text).toContain("700");
    expect(text).not.toMatch(/900|400|2026-11-30/);
  });

  it("gives Scenario planning no figures and asks for none", async () => {
    const { emptyPlanning, fetchBettyPlanning } = await import("./planning");
    expect(await fetchBettyPlanning("scenario", SG)).toEqual(emptyPlanning());
    expect(api.listTables).not.toHaveBeenCalled();
  });
});

describe("isReleasedBettySlice", () => {
  it("follows the reviewed list, and withholds what is not on it", () => {
    expect(isReleasedBettySlice("agg_market_native", "postingKpis")).toBe(true);
    expect(isReleasedBettySlice("agg_market_native", "talentFlow")).toBe(false);
    expect(isReleasedBettySlice("agg_sg_account_vision_native", "anything")).toBe(true);
    expect(isReleasedBettySlice("agg_planning_native", "levers")).toBe(false);
  });
});
