import { describe, expect, it } from "vitest";

import {
  landscapePoint,
  parseLandscapeRows,
  buildLandscapeData,
  attachLandscapeNative,
  latestLandscapeSnapshot,
} from "./landscape";

describe("Landscape table contract", () => {
  it("suppresses small counts and their shares, including stored unsuppressed values", () => {
    expect(landscapePoint("Small", 4, 12)).toEqual({ label: "Small", count: null, percent: null });
    expect(landscapePoint("Missing", null, 12).percent).toBeNull();
    expect(landscapePoint("Visible", 5, 12).percent).toBe(12);
    expect(landscapePoint("Zero", 0, 0).count).toBeNull();
  });

  it("reads JSON text cells and refuses malformed JSON instead of inventing empty data", () => {
    expect(parseLandscapeRows('[{"label":"Synthetic","headcount":9}]')).toHaveLength(1);
    expect(() => parseLandscapeRows("broken")).toThrow();
    expect(() => parseLandscapeRows('{"label":"wrong shape"}')).toThrow();
  });

  it("preserves suppressed composition and partial structure without reconstructing totals", () => {
    const data = buildLandscapeData({
      composition: {
        role_family_rows: JSON.stringify([
          { role_family: "Synthetic", headcount: null, share: 20 },
        ]),
      },
      metrics: [{ table_name: "people", count: 4 }],
      structure: {
        total: 25,
        partial: true,
        group_to_family: JSON.stringify([{ source: "Group", target: "Family", count: 3 }]),
      },
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    expect(data.panels.roleFamily).toEqual([{ label: "Synthetic", count: null, percent: null }]);
    expect(data.metrics.people).toBeNull();
    expect(data.structure.total).toBe(25);
    expect(data.structure.partial).toBe(true);
    expect(data.structure.groupToFamily[0]?.count).toBeNull();
  });

  it("uses diagnostic employee coverage for manager spans and suppresses hidden spans", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      demographics: [],
      matrix: [],
      diagnostics: {
        chartGroups: [
          {
            charts: [
              {
                id: "manager-span",
                rows: [
                  { label: "Visible", count: 8, value: 45, percent: 50 },
                  { label: "Hidden", count: 2, value: 7, percent: 10 },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(data.panels.managerSpan?.[0]?.count).toBe(45);
    expect(data.panels.managerSpan?.[1]).toEqual({ label: "Hidden", count: null, percent: null });
  });
});

describe("native Landscape projections", () => {
  it("keeps ratios distinct from counts and does not derive withheld role changes", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    attachLandscapeNative(data, {
      career: [],
      supOrg: [],
      contractor: [],
      content: [],
      retention: [],
      mdRatio: [{ partner: "Synthetic", total_hc: 20, md_to_non_md: 3 }],
      roleDemand: [
        {
          role: "Synthetic",
          role_family: "Engineering",
          period: "current",
          role_count: 20,
          trend_status: "withheld",
          period_start: "2026-10-01",
          period_end: "2026-11-01",
          withheld: true,
        },
        { role: "Synthetic", role_family: "Engineering", period: "prior", role_count: null },
      ],
    });
    expect(data.panels.mdRatio?.[0]?.value).toBe(3);
    expect(data.roleDemand[0]?.change).toBeNull();
    expect(data.roleDemand[0]?.previous).toBeNull();
  });
  it("splits the manager out of a unit name and keeps a name it cannot split", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    attachLandscapeNative(data, {
      career: [],
      supOrg: [
        { level: 1, org_unit: "Finance (Jane Tan)", headcount: 30 },
        { level: 1, org_unit: "Finance (Ravi Kumar (Inherited))", headcount: 25 },
        { level: 1, org_unit: "Unmatched name)", headcount: 20 },
      ],
      contractor: [],
      content: [],
      retention: [],
      mdRatio: [],
      roleDemand: [],
    });
    expect(data.panels.supOrg?.map((point) => point.label)).toEqual([
      "Finance · Jane Tan",
      "Finance · Ravi Kumar",
      "Unmatched name)",
    ]);
  });
  it("collapses a repeated manager, drops empty managers and keeps a name with no head", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    attachLandscapeNative(data, {
      career: [],
      supOrg: [
        { level: 1, org_unit: "Ops (Sam Lee (Sam Lee))", headcount: 50 },
        { level: 1, org_unit: "Legal ()", headcount: 40 },
        { level: 1, org_unit: "Risk (Inherited)", headcount: 30 },
        { level: 1, org_unit: "(Solo)", headcount: 20 },
      ],
      contractor: [],
      content: [],
      retention: [],
      mdRatio: [],
      roleDemand: [],
    });
    expect(data.panels.supOrg?.map((point) => point.label)).toEqual([
      "Ops",
      "Legal",
      "Risk",
      "(Solo)",
    ]);
  });
});

describe("Landscape import snapshots", () => {
  it("drops old named rows and hides an empty newest scope", () => {
    const rows = [
      {
        label: "Old named category",
        count: 40,
        snapshot_at: "2026-10-01T00:00:00.000000Z",
        scope_marker: false,
      },
      {
        label: "__scope__",
        count: null,
        snapshot_at: "2026-11-01T00:00:00.000000Z",
        scope_marker: true,
      },
    ];
    expect(latestLandscapeSnapshot(rows)).toEqual([]);
  });
  it("honors withheld flags even when an importer retained an old numeric cell", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    attachLandscapeNative(data, {
      career: [
        { metric: "career", label: "Synthetic", current_count: 80, percent: 80, withheld: true },
      ],
      mdRatio: [],
      roleDemand: [],
      supOrg: [],
      contractor: [],
      content: [],
      retention: [],
    });
    expect(data.panels.career?.[0]?.count).toBeNull();
    expect(data.panels.career?.[0]?.percent).toBeNull();
  });
});
