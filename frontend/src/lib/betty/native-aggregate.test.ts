import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  countCell,
  countTable,
  dateCell,
  familyGroups,
  formatCount,
  GATED_ISSUE_URL,
  parseAggregateRows,
  publishedCount,
  readNativeAggregate,
  textValue,
  type AggregateRow,
} from "./native-aggregate";
import { readBettyRows, type BettyRow } from "./tables-source";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

function row(
  overrides: Partial<AggregateRow> & { values?: Record<string, unknown> } = {},
): AggregateRow {
  return {
    country: "SG",
    slice: "headcount",
    key: "employees",
    withheld: false,
    values: {},
    ...overrides,
  };
}

function storedRow(
  values: Record<string, unknown> | string,
  extra: Partial<BettyRow> = {},
): BettyRow {
  return {
    country_code: "SG",
    sector_scope: "all",
    slice_key: "headcount",
    row_key: "employees",
    payload: values,
    withheld: false,
    scope_marker: false,
    ...extra,
  } as BettyRow;
}

describe("parseAggregateRows", () => {
  it("reads object and JSON-text payloads and drops scope markers", () => {
    const parsed = parseAggregateRows([
      storedRow({ count: 7 }),
      storedRow(JSON.stringify({ count: null }), { row_key: "text", withheld: true }),
      storedRow({}, { slice_key: "__scope__", row_key: "__scope__", scope_marker: true }),
    ]);
    expect(parsed).toEqual([
      {
        country: "SG",
        slice: "headcount",
        key: "employees",
        withheld: false,
        values: { count: 7 },
      },
      { country: "SG", slice: "headcount", key: "text", withheld: true, values: { count: null } },
    ]);
  });

  it("refuses a payload that is not an object", () => {
    expect(() => parseAggregateRows([storedRow("[1,2]")])).toThrow();
  });
});

describe("publishedCount", () => {
  it("publishes a count of five or more and withholds every other value", () => {
    expect(publishedCount(row({ values: { count: 5 } }))).toBe(5);
    expect(publishedCount(row({ values: { count: 4 } }))).toBeNull();
    expect(publishedCount(row({ values: { count: 0 } }))).toBeNull();
    expect(publishedCount(row({ values: { count: null } }))).toBeNull();
    expect(publishedCount(row({ values: { count: "7" } }))).toBeNull();
  });

  it("withholds a row marked withheld even when its count is large", () => {
    expect(publishedCount(row({ withheld: true, values: { count: 900 } }))).toBeNull();
  });

  it("returns null for a missing row", () => {
    expect(publishedCount(undefined)).toBeNull();
  });
});

describe("text, count and date cells", () => {
  it("groups counts in the source number format", () => {
    expect(formatCount(1234)).toBe("1,234");
    expect(formatCount(7)).toBe("7");
  });

  it("reads only non-empty strings as text", () => {
    expect(textValue(row({ values: { label: "Job postings" } }), "label")).toBe("Job postings");
    expect(textValue(row({ values: { label: "" } }), "label")).toBeNull();
    expect(textValue(row({ values: { label: 3 } }), "label")).toBeNull();
    expect(textValue(undefined, "label")).toBeNull();
  });

  it("shows a published count, withholds a small one, and withholds a missing row", () => {
    expect(countCell(row({ values: { count: 12 } }))).toEqual({ kind: "value", text: "12" });
    expect(countCell(row({ values: { count: 3 } }))).toEqual({ kind: "withheld" });
    expect(countCell(undefined)).toEqual({ kind: "withheld" });
  });

  it("keeps a recorded date and marks a null date as not recorded", () => {
    expect(dateCell("2026-11-01")).toEqual({ kind: "value", text: "2026-11-01" });
    expect(dateCell(null)).toEqual({ kind: "notRecorded" });
  });

  it("builds a table with one cell per row", () => {
    const table = countTable(
      ["measure", "postings"],
      [row({ values: { label: "Job postings", count: 9 } })],
      (item) => textValue(item, "label") ?? item.key,
    );
    expect(table).toEqual({
      columns: ["measure", "postings"],
      rows: [{ label: "Job postings", cells: [{ kind: "value", text: "9" }] }],
    });
  });
});

describe("familyGroups", () => {
  it("groups rows by family label and metric, falling back to the row key", () => {
    const groups = familyGroups([
      row({ values: { label: "atp", metric: "files", count: 6 }, key: "atp/files" }),
      row({ values: { label: "atp", metric: "critical", count: 2 }, key: "atp/critical" }),
      row({ values: {}, key: "unlabelled/row" }),
    ]);
    expect(groups.map((group) => group.family)).toEqual(["atp", "unlabelled/row"]);
    expect(Object.keys(groups[0]?.metrics ?? {})).toEqual(["files", "critical"]);
    expect(Object.keys(groups[1]?.metrics ?? {})).toEqual(["unlabelled/row"]);
  });
});

describe("readNativeAggregate", () => {
  beforeEach(() => {
    vi.mocked(readBettyRows).mockReset();
  });

  it("reads one country's all-sector rows and stops at a short page", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([storedRow({ count: 6 })]);
    const rows = await readNativeAggregate("agg_synthesis_native", "SG");
    expect(rows).toHaveLength(1);
    expect(readBettyRows).toHaveBeenCalledWith("agg_synthesis_native", {
      columns: [
        "country_code",
        "sector_scope",
        "slice_key",
        "row_key",
        "payload",
        "withheld",
        "scope_marker",
      ],
      filters: [
        { column: "country_code", op: "eq", value: "SG" },
        { column: "sector_scope", op: "eq", value: "all" },
      ],
      limit: 100,
      skip: 0,
    });
  });

  it("reads every country when no country is given", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([]);
    await readNativeAggregate("agg_internal_native");
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_internal_native",
      expect.objectContaining({
        filters: [{ column: "sector_scope", op: "eq", value: "all" }],
      }),
    );
  });

  it("pages until a short page and concatenates the pages", async () => {
    const full = Array.from({ length: 100 }, () => storedRow({ count: 5 }));
    vi.mocked(readBettyRows)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([storedRow({ count: 9 })]);
    const rows = await readNativeAggregate("agg_synthesis_native");
    expect(rows).toHaveLength(101);
    expect(vi.mocked(readBettyRows).mock.calls.map((call) => call[1].skip)).toEqual([0, 100]);
  });

  it("refuses an aggregate longer than the paging bound instead of truncating it", async () => {
    const full = Array.from({ length: 100 }, () => storedRow({ count: 5 }));
    vi.mocked(readBettyRows).mockResolvedValue(full);
    await expect(readNativeAggregate("agg_internal_native")).rejects.toThrow(
      "exceeds the Tables paging bound",
    );
    expect(readBettyRows).toHaveBeenCalledTimes(20);
  });

  it("names the parity decision that gates held views", () => {
    expect(GATED_ISSUE_URL).toBe("https://github.com/t3grp/agenticos-betty/issues/100");
  });
});
