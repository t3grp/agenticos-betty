import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ backendFetch: vi.fn(), cookies: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = api.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));
vi.mock("@/lib/betty-access", () => ({ bettyOrgId: () => "betty-org" }));
vi.mock("@/lib/server-api", () => ({ backendFetch: api.backendFetch }));

import type { ColumnDef, RecordList, TableRead } from "@/types/tables";
import { fetchBettyJobsResearchData } from "./jobs-research";

const choice = (label: string) => ({ id: `${label}-id`, label, archived: false });
function makeColumn(label: string, options: string[] = []): ColumnDef {
  return {
    id: label,
    label,
    type: options.length ? "single_select" : "text",
    nullable: true,
    default: null,
    options: options.map(choice),
    archived: false,
  };
}

function makeTable(id: string, name: string, labels: Record<string, string[]>): TableRead {
  return {
    id,
    name,
    columns: Object.entries(labels).map(([label, options]) => makeColumn(label, options)),
  } as TableRead;
}

const findings = makeTable("findings", "Betty · research_findings", {
  row_id: [],
  claim: [],
  period_start: [],
  period_end: [],
  figure: [],
  unit: ["count"],
  figure_status: ["value", "withheld"],
  withheld_reason: ["small_count"],
  source_url: [],
  status: ["draft", "verified", "disputed"],
  check_status: ["pending", "verified", "disputed"],
  privacy_status: ["pass", "block"],
  raw_value: [],
  n: [],
  observation_ids: [],
});
const briefs = makeTable("briefs", "Betty · research_briefs", {
  brief_date: [],
  summary: [],
  status: ["draft", "published"],
  privacy_status: ["pass", "block"],
});

function record(table: TableRead, values: Record<string, unknown>) {
  return {
    values: Object.fromEntries(
      Object.entries(values).map(([label, value]) => [
        table.columns.find((column) => column.label === label)?.id,
        value,
      ]),
    ),
  } as RecordList["items"][number];
}

describe("Betty jobs research server fetcher", () => {
  beforeEach(() => {
    api.cookies.clear();
    api.cookies.set("agenticos_access_token", "synthetic-access");
    api.backendFetch.mockReset();
    api.backendFetch.mockImplementation(
      async (endpoint: string, options?: { params?: { q?: string }; body?: string }) => {
        if (endpoint === "/api/v1/tables") {
          const table = options?.params?.q?.endsWith("findings") ? findings : briefs;
          return { items: [{ id: table.id, name: table.name, archived_at: null }], total: 1 };
        }
        if (endpoint === "/api/v1/tables/findings") return findings;
        if (endpoint === "/api/v1/tables/briefs") return briefs;
        if (endpoint.endsWith("/records/query")) {
          if (endpoint.includes("/findings/")) {
            return {
              items: [
                record(findings, {
                  row_id: "finding-1",
                  claim: "A synthetic claim says 4 applicants.",
                  period_start: "2026-12-01",
                  period_end: "2026-12-02",
                  figure: 4,
                  unit: "count-id",
                  figure_status: "withheld-id",
                  withheld_reason: "small_count-id",
                  source_url: "https://example.test/evidence",
                  status: "verified-id",
                  check_status: "verified-id",
                  privacy_status: "pass-id",
                  raw_value: 4,
                  n: 4,
                }),
                record(findings, {
                  claim: "Another synthetic claim says 3 applicants.",
                  period_start: "2026-12-03",
                  period_end: "2026-12-03",
                  figure: 3,
                  unit: "count-id",
                  figure_status: "value-id",
                  status: "verified-id",
                  check_status: "verified-id",
                  privacy_status: "pass-id",
                  n: 3,
                }),
              ],
              skip: 0,
              limit: 100,
              has_more: false,
            };
          }
          return {
            items: [
              record(briefs, {
                brief_date: "2026-12-11",
                summary: "Verified synthetic brief.",
                status: "published-id",
                privacy_status: "pass-id",
              }),
            ],
            skip: 0,
            limit: 100,
            has_more: false,
          };
        }
        throw new Error(`Unexpected backend request: ${endpoint}`);
      },
    );
  });

  it("filters in the backend query and never returns a withheld figure or its claim", async () => {
    const result = await fetchBettyJobsResearchData(new Date("2026-12-11T04:00:00.000Z"));
    const calls = api.backendFetch.mock.calls as [string, { body?: string }?][];
    const findingCall = calls.find(([endpoint]) => endpoint.endsWith("/findings/records/query"));
    const briefCall = calls.find(([endpoint]) => endpoint.endsWith("/briefs/records/query"));
    const findingQuery = JSON.parse(findingCall?.[1]?.body ?? "{}") as {
      columns: string[];
      filters: { column_id: string; op: string; value: string }[];
    };
    const briefQuery = JSON.parse(briefCall?.[1]?.body ?? "{}") as {
      filters: { column_id: string; op: string; value: string }[];
    };

    expect(findingQuery.filters).toEqual([
      { column_id: "status", op: "eq", value: "verified-id" },
      { column_id: "check_status", op: "eq", value: "verified-id" },
      { column_id: "privacy_status", op: "eq", value: "pass-id" },
    ]);
    expect(findingQuery.columns).not.toContain("raw_value");
    expect(findingQuery.columns).not.toContain("row_id");
    expect(findingQuery.columns).not.toContain("observation_ids");
    expect(briefQuery.filters).toContainEqual({
      column_id: "privacy_status",
      op: "eq",
      value: "pass-id",
    });
    expect(result.brief?.summary).toBe("Verified synthetic brief.");
    expect(result.findings[0]).toMatchObject({
      claim: null,
      figure: null,
      unit: null,
      withheldReason: "small_count",
      evidenceUrl: "https://example.test/evidence",
    });
    expect(result.findings[0]).not.toHaveProperty("n");
    expect(result.findings[1]).toMatchObject({
      claim: null,
      figure: null,
      unit: null,
      withheldReason: "small_count",
    });
    expect(result.findings[1]).not.toHaveProperty("n");
  });

  it("returns the empty state when the research tables are not provisioned yet", async () => {
    api.backendFetch.mockImplementation(async (endpoint: string) => {
      if (endpoint === "/api/v1/tables") return { items: [], total: 0 };
      throw new Error(`Unexpected backend request: ${endpoint}`);
    });
    await expect(fetchBettyJobsResearchData()).resolves.toEqual({ brief: null, findings: [] });
  });

  it("still throws when a provisioned research table has an incomplete schema", async () => {
    const broken = makeTable("findings", "Betty · research_findings", { claim: [] });
    api.backendFetch.mockImplementation(
      async (endpoint: string, options?: { params?: { q?: string } }) => {
        if (endpoint === "/api/v1/tables") {
          const table = options?.params?.q?.endsWith("findings") ? broken : briefs;
          return { items: [{ id: table.id, name: table.name, archived_at: null }], total: 1 };
        }
        if (endpoint === "/api/v1/tables/findings") return broken;
        if (endpoint === "/api/v1/tables/briefs") return briefs;
        throw new Error(`Unexpected backend request: ${endpoint}`);
      },
    );
    await expect(fetchBettyJobsResearchData()).rejects.toThrow(
      "Research table schema is incomplete",
    );
  });
});
