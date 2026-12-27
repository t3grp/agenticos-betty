import { describe, expect, it } from "vitest";

import {
  landscapePoint,
  parseLandscapeRows,
  buildLandscapeData,
  attachLandscapeNative,
  attachLandscapeMixRollups,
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
  it("derives workforce shares from the visible total and not from the supplied share", () => {
    const data = buildLandscapeData({
      composition: {
        worker_type_rows: JSON.stringify([
          { worker_type: "Permanent", headcount: 30, share: 10 },
          { worker_type: "Contract", headcount: 10, share: 90 },
        ]),
      },
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    expect(data.panels.workforce).toEqual([
      { label: "Permanent", count: 30, percent: 75 },
      { label: "Contract", count: 10, percent: 25 },
    ]);
  });
  it("publishes a demographic row under the panel its mix type names", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [{ mix_type: "tenure", label: "0-2 years", count: 30, percent: 40 }],
      matrix: [],
    });
    expect(data.panels.tenure).toEqual([{ label: "0-2 years", count: 30, percent: 40 }]);
  });
  it("skips a diagnostic chart that names no known panel and publishes nothing from it", () => {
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
              { id: "unmapped-chart", rows: [{ label: "Unmapped", count: 30, percent: 50 }] },
            ],
          },
        ],
      },
    });
    expect(Object.values(data.panels).flat()).toEqual([]);
  });
  it("publishes matrix cells and hides a count below the visible threshold", () => {
    const data = buildLandscapeData({
      composition: {},
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [
        { level_label: "Senior", industry: "Retail", count: 12 },
        { level_label: "Junior", industry: "Retail", count: 3 },
      ],
    });
    expect(data.matrix).toEqual([
      { level: "Senior", industry: "Retail", count: 12 },
      { level: "Junior", industry: "Retail", count: null },
    ]);
  });
});

const noNativeRows = {
  career: [],
  supOrg: [],
  contractor: [],
  content: [],
  retention: [],
  mdRatio: [],
  roleDemand: [],
};
const syntheticDemographics = (
  demographics: Parameters<typeof buildLandscapeData>[0]["demographics"] = [
    { mix_type: "tenure", label: "0-2 years", count: 30, percent: 40 },
    { mix_type: "tenure", label: "2-5 years", count: 45, percent: 60 },
    { mix_type: "employee_type", label: "Permanent", count: 75, percent: 100 },
    { mix_type: "industry", label: "Synthetic industry", count: 75, percent: 100 },
  ],
) =>
  buildLandscapeData({
    composition: {},
    metrics: [],
    structure: {},
    diagnostics: null,
    demographics,
    matrix: [],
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
  it("orders career rows by sort order before publishing them", () => {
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
        { metric: "career", label: "Later", current_count: 20, percent: 40, sort_order: 2 },
        { metric: "career", label: "Earlier", current_count: 30, percent: 60, sort_order: 1 },
      ],
      supOrg: [],
      contractor: [],
      content: [],
      retention: [],
      mdRatio: [],
      roleDemand: [],
    });
    expect(data.panels.career?.map((point) => [point.label, point.count])).toEqual([
      ["Earlier", 30],
      ["Later", 20],
    ]);
  });
  it("does not publish a role whose only row is a prior period", () => {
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
      mdRatio: [],
      roleDemand: [
        { role: "Former role", role_family: "Engineering", period: "prior", role_count: 15 },
      ],
    });
    expect(data.roleDemand).toEqual([]);
    expect(data.panels.roleDemand).toEqual([]);
  });
  it("orders role demand by current count, largest first", () => {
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
      mdRatio: [],
      roleDemand: [
        {
          role: "Smaller role",
          role_family: "Operations",
          period: "current",
          role_count: 10,
          trend_status: "stable",
          period_start: "2026-10-01",
          period_end: "2026-11-01",
          withheld: false,
        },
        {
          role: "Larger role",
          role_family: "Engineering",
          period: "current",
          role_count: 30,
          trend_status: "stable",
          period_start: "2026-10-01",
          period_end: "2026-11-01",
          withheld: false,
        },
      ],
    });
    expect(data.roleDemand.map((row) => [row.label, row.count])).toEqual([
      ["Larger role", 30],
      ["Smaller role", 10],
    ]);
  });
  it("labels retention signals by category and keeps key talent in its own panel", () => {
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
      mdRatio: [],
      roleDemand: [],
      retention: [
        { signal: "Mobility (GCP)", value: "Yes", headcount: 10, withheld: false },
        { signal: "Mobility (GCP)", value: "No", headcount: 90, withheld: false },
        { signal: "Programme", value: "P2 - Graduate Scheme", headcount: 25, withheld: false },
        { signal: "Key Talent Indicator", value: "High", headcount: 12, withheld: false },
      ],
    });
    expect(data.panels.mobility?.map((point) => [point.label, point.count])).toEqual([
      ["Mobility (GCP): Yes", 10],
      ["Mobility (GCP): No", 90],
      ["Programme: P2 - Graduate Scheme", 25],
    ]);
    expect(data.panels.keyTalent?.map((point) => [point.label, point.count])).toEqual([
      ["Key Talent Indicator: High", 12],
    ]);
  });
  it("publishes content counts and hides both counts of a withheld metric", () => {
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
      retention: [],
      mdRatio: [],
      roleDemand: [],
      content: [
        { metric: "Visible metric", count: 40, people: 35, withheld: false },
        { metric: "Hidden metric", count: 50, people: 45, withheld: true },
      ],
    });
    expect(data.content).toEqual([
      { metric: "Visible metric", count: 40, people: 35, withheld: false },
      { metric: "Hidden metric", count: null, people: null, withheld: true },
    ]);
  });
  it("publishes contractor totals, service groups and end bands with suppression applied", () => {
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
      content: [],
      retention: [],
      mdRatio: [],
      roleDemand: [],
      contractor: [
        { metric: "active_total", label: "All", count: 20, as_of: "2026-11-01", withheld: false },
        { metric: "ending90", label: "Ending", count: 10, as_of: "2026-11-01", withheld: false },
        {
          metric: "service_group",
          label: "Engineering",
          count: 12,
          as_of: "2026-11-01",
          withheld: false,
        },
        {
          metric: "service_group",
          label: "Operations",
          count: 8,
          as_of: "2026-11-01",
          withheld: false,
        },
        {
          metric: "end_band",
          label: "Within 30 days",
          count: 6,
          as_of: "2026-11-01",
          withheld: false,
        },
        {
          metric: "end_band",
          label: "31 to 90 days",
          count: 4,
          as_of: "2026-11-01",
          withheld: false,
        },
      ],
    });
    expect(data.contractor).toEqual({
      asOf: "2026-11-01",
      total: 20,
      ending90: 10,
      serviceGroups: [
        { label: "Engineering", count: 12, percent: null, pooled: false, withheld: false },
        { label: "Operations", count: 8, percent: null, pooled: false, withheld: false },
      ],
      endBands: [
        { label: "Within 30 days", count: 6, percent: null, pooled: false, withheld: false },
        { label: "31 to 90 days", count: null, percent: null, pooled: false, withheld: false },
      ],
    });
  });
  it("puts contract end bands in time order", () => {
    const data = attachLandscapeNative(syntheticDemographics(), {
      ...noNativeRows,
      contractor: ["d61_90", "d0_30", "d31_60"].map((label) => ({
        metric: "end_band",
        label,
        count: 10,
      })),
    });
    expect(data.contractor?.endBands.map((row) => row.label)).toEqual([
      "d0_30",
      "d31_60",
      "d61_90",
    ]);
  });
  it("leaves the rollup's mixes alone where the native tables do not cover the country", () => {
    const panels = ["tenure", "employeeType", "industry"];
    const covered = attachLandscapeNative(syntheticDemographics(), noNativeRows);
    expect(panels.map((panel) => covered.panels[panel])).toEqual([[], [], []]);
    const other = attachLandscapeNative(syntheticDemographics(), noNativeRows, false);
    expect(panels.map((panel) => other.panels[panel]?.length)).toEqual([2, 1, 1]);
    expect(other.panels.career).toEqual([]);
  });
  const mixOf = (counts: (number | null)[]) => {
    const total = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
    return counts.map((count, index) => ({
      label: `Synthetic band ${index}`,
      count,
      percent: ((count ?? 0) / total) * 100,
    }));
  };
  it.each([
    ["one small row beside a zero", [200, 3, 0]],
    ["two rows of one person", [200, 1, 1]],
    ["one small row among large ones", [60, 37, 3]],
    ["a row the import withheld", [200, null]],
  ])("withholds every share of a mix with %s", (_, counts) => {
    for (const mix_type of ["tenure", "employee_type", "industry"]) {
      const data = attachLandscapeNative(
        syntheticDemographics(mixOf(counts).map((row) => ({ mix_type, ...row }))),
        noNativeRows,
        false,
      );
      const rows = Object.values(data.panels).flat();
      expect(rows).toHaveLength(counts.length);
      expect(rows.every((row) => row.count === null && row.percent === null && row.withheld)).toBe(
        true,
      );
    }
  });
  it("keeps the shares of a mix whose only empty row is a true zero", () => {
    const { tenure } = syntheticDemographics(
      mixOf([150, 50, 0]).map((row) => ({ mix_type: "tenure", ...row })),
    ).panels;
    expect(tenure?.map((row) => row.percent)).toEqual([75, 25, null]);
  });
  it("guards a mix that comes from the workbook, past the rows it lists", () => {
    const employeeType = (counts: number[]) =>
      buildLandscapeData({
        composition: {},
        metrics: [],
        structure: {},
        // The workbook replaces this mix, so its small row no longer matters.
        demographics: [{ mix_type: "employee_type", label: "Replaced", count: 2, percent: 100 }],
        matrix: [],
        diagnostics: {
          chartGroups: [{ charts: [{ id: "employee-type", rows: mixOf(counts) }] }],
        },
      }).panels.employeeType!.map((row) => row.percent);
    expect(employeeType([200, 3])).toEqual([null, null]);
    expect(employeeType([150, 50])).toEqual([75, 25]);
    const eleven = employeeType([...Array.from({ length: 10 }, () => 20), 3]);
    expect(eleven).toEqual(Array.from({ length: 10 }, () => null));
  });
  it("names the level that every listed Sup-Org unit shares, and only then", () => {
    const unit = (level: string) => ({ level, org_unit: "Unit " + level, headcount: 20 });
    const level = (...levels: string[]) =>
      attachLandscapeNative(syntheticDemographics(), {
        ...noNativeRows,
        supOrg: levels.map(unit),
      }).supOrgLevel;
    expect(level("Level 3", "Level 3")).toBe("Level 3");
    expect(level("Level 3", "Level 4")).toBeUndefined();
  });
  it("keeps a unit name with no bracketed manager as the whole name", () => {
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
      contractor: [],
      content: [],
      retention: [],
      mdRatio: [],
      roleDemand: [],
      supOrg: [{ level: 1, org_unit: "Facilities", headcount: 15 }],
    });
    expect(data.panels.supOrg?.map((point) => [point.label, point.count])).toEqual([
      ["Facilities", 15],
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

describe("live mix rollups", () => {
  it("attaches live rollup panels and leaves composition panels in place when a rollup is empty", () => {
    const data = buildLandscapeData({
      composition: {
        industry_cluster_rows: JSON.stringify([{ leadership_cluster: "HMPS", headcount: 60 }]),
        worker_type_rows: JSON.stringify([{ worker_type: "employee", headcount: 80 }]),
      },
      metrics: [],
      structure: {},
      diagnostics: null,
      demographics: [],
      matrix: [],
    });
    const attached = attachLandscapeMixRollups(data, {
      serviceLine: [landscapePoint("Synthetic delivery", 80, 80)],
      workerType: [],
      industryClusters: [landscapePoint("Health & Public Service", 60)],
    });
    expect(attached.mixRollups?.serviceLine).toHaveLength(1);
    expect(attached.panels.serviceLine?.[0]?.label).toBe("Synthetic delivery");
    expect(attached.panels.industryClusters?.[0]?.label).toBe("Health & Public Service");
    // The worker-type rollup is empty: the composition workforce panel stays.
    expect(attached.panels.workforce?.[0]?.label).toBe("employee");
    expect(attached.panels.workerType).toBeUndefined();
  });

  it("keeps every composition panel when all three rollups are empty and replaces them when present", () => {
    const empty = () =>
      buildLandscapeData({
        composition: {},
        metrics: [],
        structure: {},
        diagnostics: null,
        demographics: [],
        matrix: [],
      });
    const none = attachLandscapeMixRollups(empty(), {
      serviceLine: [],
      workerType: [],
      industryClusters: [],
    });
    expect(none.panels.serviceLine).toBeUndefined();
    expect(none.panels.workerType).toBeUndefined();
    expect(none.panels.industryClusters).toEqual([]);
    const all = attachLandscapeMixRollups(empty(), {
      serviceLine: [landscapePoint("Synthetic delivery", 80, 80)],
      workerType: [landscapePoint("employee", 80)],
      industryClusters: [landscapePoint("Synthetic cluster", 60)],
    });
    expect(all.panels.workerType?.[0]?.label).toBe("employee");
  });
});
