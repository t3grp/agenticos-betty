import { describe, expect, it } from "vitest";

import { landscapePoint, parseLandscapeRows, buildLandscapeData } from "./landscape";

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
