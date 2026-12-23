import { beforeEach, describe, expect, it, vi } from "vitest";

const tablesApi = vi.hoisted(() => ({
  listTables: vi.fn(),
  getTable: vi.fn(),
  queryRecords: vi.fn(),
}));

vi.mock("@/lib/tables-api", () => tablesApi);
vi.mock("./people-disclosure", () => import("@/test-utils/people-disclosure-lifted"));

const SCOPE_TABLE = {
  id: "t-scope",
  name: "Betty · dashboard_workforce_scope_rollup",
  archived_at: null,
  columns: [
    { id: "c-cc", label: "country_code" },
    { id: "c-country", label: "country" },
    { id: "c-mode", label: "default_scope_mode" },
    { id: "c-basis", label: "scope_basis" },
    { id: "c-src", label: "source_headcount" },
    { id: "c-scoped", label: "scoped_headcount" },
    { id: "c-excl", label: "excluded_headcount" },
    { id: "c-refreshed", label: "refreshed_at" },
  ],
};

const INSIGHT_TABLE = {
  id: "t-insight",
  name: "Betty · insight_card_stream",
  archived_at: null,
  columns: [
    { id: "i-headline", label: "headline" },
    { id: "i-evidence", label: "evidence_summary" },
    { id: "i-action", label: "recommended_action" },
    { id: "i-conf", label: "confidence_label" },
    { id: "i-valid", label: "validation_status" },
    { id: "i-rbac", label: "rbac_scope" },
    { id: "i-why", label: "why_paths" },
    { id: "i-scope", label: "country_scope" },
    { id: "i-sev", label: "severity_score" },
  ],
};

function tableFor(name: string) {
  if (name === "Betty · dashboard_workforce_scope_rollup") return SCOPE_TABLE;
  if (name === "Betty · insight_card_stream") return INSIGHT_TABLE;
  throw new Error(`unexpected table ${name}`);
}

/** Looks up the row values by column id, the way the Tables API keys them. */
function record(values: Record<string, unknown>) {
  return { id: "r", values };
}

beforeEach(() => {
  vi.resetModules();
  tablesApi.listTables.mockReset();
  tablesApi.getTable.mockReset();
  tablesApi.queryRecords.mockReset();
  tablesApi.listTables.mockImplementation(async ({ search }: { search: string }) => ({
    items: [
      { id: "wrong", name: `${search} (old copy)`, archived_at: null },
      { id: "gone", name: search, archived_at: "2026-11-01T00:00:00Z" },
      ...(search === "Betty · insight_card_stream" ||
      search === "Betty · dashboard_workforce_scope_rollup"
        ? [{ id: tableFor(search).id, name: search, archived_at: null }]
        : []),
    ],
  }));
  tablesApi.getTable.mockImplementation(async (id: string) =>
    id === "t-scope" ? SCOPE_TABLE : INSIGHT_TABLE,
  );
});

async function loadModule() {
  return import("./tables-source");
}

describe("resolveBettyTable", () => {
  it("finds the live table by its exact 'Betty · <name>' and caches it", async () => {
    const mod = await loadModule();
    const first = await mod.resolveBettyTable("insight_card_stream");
    expect(first.id).toBe("t-insight");
    expect(tablesApi.listTables).toHaveBeenCalledWith({
      search: "Betty · insight_card_stream",
      limit: 100,
    });
    await mod.resolveBettyTable("insight_card_stream");
    expect(tablesApi.listTables).toHaveBeenCalledTimes(1);
  });

  it("ignores archived tables and near-name matches", async () => {
    tablesApi.listTables.mockResolvedValueOnce({
      items: [
        { id: "a", name: "Betty · insight_card_stream", archived_at: "2026-11-01T00:00:00Z" },
        { id: "b", name: "Betty · insight_card_stream copy", archived_at: null },
      ],
    });
    const mod = await loadModule();
    await expect(mod.resolveBettyTable("insight_card_stream")).rejects.toThrow(
      '"Betty · insight_card_stream" is not in AgenticOS Tables',
    );
  });

  it("does not cache a failed lookup, so a later read retries", async () => {
    tablesApi.listTables.mockRejectedValueOnce(new Error("network"));
    const mod = await loadModule();
    await expect(mod.resolveBettyTable("insight_card_stream")).rejects.toThrow("network");
    await expect(mod.resolveBettyTable("insight_card_stream")).resolves.toMatchObject({
      id: "t-insight",
    });
    expect(tablesApi.listTables).toHaveBeenCalledTimes(2);
  });
});

describe("readBettyRows", () => {
  it("sends column ids, filters and a bounded page, and returns rows keyed by label", async () => {
    tablesApi.queryRecords.mockResolvedValueOnce({
      items: [record({ "i-headline": "Hi", "i-sev": 4 })],
    });
    const mod = await loadModule();
    const rows = await mod.readBettyRows("insight_card_stream", {
      columns: ["headline", "severity_score"],
      filters: [{ column: "country_scope", op: "in", value: ["TH", "SEA"] }],
      sort: { column: "severity_score", direction: "desc" },
      limit: 8,
    });
    expect(rows).toEqual([{ headline: "Hi", severity_score: 4 }]);
    expect(tablesApi.queryRecords).toHaveBeenCalledWith("t-insight", {
      columns: ["i-headline", "i-sev"],
      filters: [{ column_id: "i-scope", op: "in", value: ["TH", "SEA"] }],
      sort: { by: "i-sev", direction: "desc" },
      skip: 0,
      limit: 8,
    });
  });

  it("defaults to created_at ascending when no sort is given", async () => {
    tablesApi.queryRecords.mockResolvedValueOnce({ items: [] });
    const mod = await loadModule();
    await mod.readBettyRows("dashboard_workforce_scope_rollup", {
      columns: ["country_code"],
      limit: 100,
    });
    expect(tablesApi.queryRecords.mock.calls[0]?.[1]).toMatchObject({
      sort: { by: "created_at", direction: "asc" },
    });
  });

  it("names the missing column rather than reading the wrong one", async () => {
    const mod = await loadModule();
    await expect(
      mod.readBettyRows("insight_card_stream", { columns: ["no_such_column"], limit: 1 }),
    ).rejects.toThrow('"Betty · insight_card_stream" has no column "no_such_column"');
    expect(tablesApi.queryRecords).not.toHaveBeenCalled();
  });
});

describe("fetchBettyBootstrapFromTables", () => {
  it("maps the scope rollup and insight cards with no pending reviews", async () => {
    tablesApi.queryRecords.mockImplementation(async (tableId: string) => {
      if (tableId === "t-scope") {
        return {
          items: [
            record({
              "c-cc": "TH",
              "c-country": "Thailand",
              "c-mode": "country",
              "c-basis": "country",
              "c-src": 900,
              "c-scoped": 700,
              "c-excl": 200,
              "c-refreshed": "2026-11-07T01:00:00Z",
            }),
            record({
              "c-cc": "ID",
              "c-country": "Indonesia",
              "c-mode": "sector",
              "c-basis": "sector",
              "c-src": 300,
              "c-scoped": 100,
              "c-excl": 200,
              "c-refreshed": "2026-11-08T01:00:00Z",
            }),
          ],
        };
      }
      return {
        items: [
          record({
            "i-headline": "Attrition up",
            "i-evidence": "Evidence",
            "i-action": "Act",
            "i-conf": "high",
            "i-valid": "validated",
            "i-rbac": "exec",
            "i-why": "paths",
          }),
        ],
      };
    });
    const mod = await loadModule();
    const bootstrap = await mod.fetchBettyBootstrapFromTables({ country: "TH", sector: "all" });

    expect(bootstrap.data.dataSource).toEqual({ type: "live", label: "AgenticOS Tables" });
    expect(bootstrap.data.pendingReviewCount).toBe(0);
    expect(bootstrap.data.scope.countries.map((c) => c.countryCode)).toEqual(["ID", "TH"]);
    expect(bootstrap.data.scope.defaultCountry).toBe("TH");
    expect(bootstrap.data.scope.countries.find((c) => c.countryCode === "TH")).toMatchObject({
      sourceHeadcount: 900,
      scopedHeadcount: 700,
      excludedHeadcount: 200,
    });
    expect(bootstrap.data.insights).toEqual([
      {
        headline: "Attrition up",
        evidence: "Evidence",
        evidenceSummary: "Evidence",
        recommendation: "Act",
        recommendedAction: "Act",
        confidence: "High",
        reviewState: "validated",
        rbacScope: "exec",
        provenance: "paths",
      },
    ]);
    expect(bootstrap.meta.generatedAt).toBe("2026-11-08T01:00:00Z");
    expect(bootstrap.meta.source).toBe("live");
  });

  it("counts all pending reviews before limiting the displayed cards to 8", async () => {
    tablesApi.queryRecords.mockImplementation(async (tableId: string) =>
      tableId === "t-scope"
        ? { items: [] }
        : {
            items: Array.from({ length: 9 }, (_, index) =>
              record({
                "i-headline": `Pending ${index + 1}`,
                "i-valid": "pending",
                "i-sev": 9 - index,
              }),
            ),
          },
    );
    const mod = await loadModule();
    const bootstrap = await mod.fetchBettyBootstrapFromTables({ country: "TH", sector: "all" });

    expect(bootstrap.data.pendingReviewCount).toBe(9);
    expect(bootstrap.data.insights).toHaveLength(8);
  });

  it("counts pending review insights when reviewState does not include approved or validated", async () => {
    tablesApi.queryRecords.mockImplementation(async (tableId: string) => {
      if (tableId === "t-scope") {
        return {
          items: [
            record({
              "c-cc": "TH",
              "c-country": "Thailand",
              "c-mode": "country",
              "c-basis": "country",
              "c-src": 100,
              "c-scoped": 80,
              "c-excl": 20,
              "c-refreshed": "2026-11-08T01:00:00Z",
            }),
          ],
        };
      }
      return {
        items: [
          record({
            "i-headline": "Insight 1",
            "i-valid": "approved",
          }),
          record({
            "i-headline": "Insight 2",
            "i-valid": "validated",
          }),
          record({
            "i-headline": "Insight 3",
            "i-valid": "pending",
          }),
        ],
      };
    });
    const mod = await loadModule();
    const bootstrap = await mod.fetchBettyBootstrapFromTables({ country: "TH", sector: "all" });
    expect(bootstrap.data.pendingReviewCount).toBe(1);
  });

  it("uses the current time when no rollup row has refreshed_at, and an empty filter model when the country is not in the rollup", async () => {
    tablesApi.queryRecords.mockImplementation(async (tableId: string) =>
      tableId === "t-scope"
        ? {
            items: [
              record({
                "c-cc": "SG",
                "c-country": "Singapore",
                "c-mode": "country",
                "c-basis": "country",
                "c-src": null,
                "c-scoped": null,
                "c-excl": null,
                "c-refreshed": null,
              }),
            ],
          }
        : { items: [] },
    );
    const mod = await loadModule();
    const before = Date.now();
    const bootstrap = await mod.fetchBettyBootstrapFromTables({ country: "TH", sector: "all" });

    expect(bootstrap.data.scope.filterModel.country).toBe("");
    expect(bootstrap.data.scope.countries[0]).toMatchObject({
      sourceHeadcount: 0,
      scopedHeadcount: 0,
      excludedHeadcount: 0,
    });
    expect(Date.parse(bootstrap.meta.generatedAt)).toBeGreaterThanOrEqual(before);
    expect(bootstrap.data.insights).toEqual([]);
  });

  it("reads a missing cell as null and renders array and empty cells as text", async () => {
    tablesApi.queryRecords.mockResolvedValueOnce({
      items: [
        record({
          "i-headline": null,
          "i-evidence": ["a", "b"],
          "i-action": "Act",
          "i-conf": "",
          "i-why": undefined,
        }),
      ],
    });
    const mod = await loadModule();
    const insights = await mod.fetchInsightCards({ country: "TH", sector: "all" });

    expect(insights).toEqual([
      {
        headline: "",
        evidence: '["a","b"]',
        evidenceSummary: '["a","b"]',
        recommendation: "Act",
        recommendedAction: "Act",
        confidence: "",
        reviewState: "",
        rbacScope: "",
        provenance: "",
      },
    ]);
  });

  it("returns null for a column the record does not carry at all", async () => {
    tablesApi.queryRecords.mockResolvedValueOnce({ items: [record({})] });
    const mod = await loadModule();
    await expect(
      mod.readBettyRows("insight_card_stream", { columns: ["headline"], limit: 1 }),
    ).resolves.toEqual([{ headline: null }]);
  });

  it("orders insights by severity, breaks ties on headline, and keeps the top 8", async () => {
    const card = (headline: string, severity: number) =>
      record({ "i-headline": headline, "i-sev": severity, "i-conf": "low" });
    tablesApi.queryRecords.mockResolvedValueOnce({
      items: [
        card("Zeta", 5),
        card("Mid", 9),
        card("Beta", 5),
        card("Alpha", 5),
        card("Low", 1),
        card("Q", 7),
        card("R", 6),
        card("S", 4),
        card("T", 3),
        card("U", 2),
      ],
    });
    const mod = await loadModule();
    const insights = await mod.fetchInsightCards({ country: "TH", sector: "all" });

    expect(insights.map((insight) => insight.headline)).toEqual([
      "Mid",
      "Q",
      "R",
      "Alpha",
      "Beta",
      "Zeta",
      "S",
      "T",
    ]);
    expect(tablesApi.queryRecords.mock.calls[0]?.[1]).toMatchObject({ limit: 100 });
  });
});
