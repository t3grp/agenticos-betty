import { describe, expect, it } from "vitest";
import { emptyReadiness, type ReadinessRow } from "./readiness";
import {
  adjacencyPairs,
  breadthBuckets,
  capabilityComparison,
  capabilityDepth,
  capabilityGaps,
  capabilityHolders,
  careerBands,
  evidenceMix,
  evidencePoints,
  flowDomain,
  learningCoverage,
  learningDays,
  learningPeriods,
  outOfScopeRows,
  peerBenchmark,
  readableLabel,
  readinessCapabilities,
  readinessDecisions,
  readinessFigure,
  readinessFlow,
  readinessHidden,
  readinessTabSlug,
  scopeMatrix,
  specialistShares,
  topByDemand,
  validationCheckpoints,
} from "./readiness-view";

let next = 0;
const row = (values: Record<string, unknown>): ReadinessRow => ({
  key: `row-${(next += 1)}`,
  withheld: false,
  values,
});
const capability = (name: string, demand: number, supply: number, extra = {}) =>
  row({
    skill_name: name,
    capability_key: name.toUpperCase(),
    readiness_scope: "included",
    market_demand: demand,
    mapped_supply: supply,
    readiness_score: 50,
    target_readiness_score: 80,
    ...extra,
  });
const data = (rows: ReadinessRow[]) => {
  const result = emptyReadiness();
  result.slices.dashboard_skills_readiness_rollup = rows;
  return result;
};

describe("readiness figures", () => {
  it("withholds counts under five and tells them apart from missing ones", () => {
    const small = row({ people: 4, evidence_confidence_score: 3 });
    expect(readinessFigure(small, "people")).toBeNull();
    expect(readinessHidden(small, "people")).toBe(true);
    // A score is not a count, so a low one is a real reading.
    expect(readinessFigure(small, "evidence_confidence_score")).toBe(3);
    expect(readinessHidden(small, "evidence_confidence_score")).toBe(false);
    expect(readinessHidden(small, "mapped_supply")).toBe(false);
    expect(readinessHidden(row({ _withheld_fields: ["people"] }), "people")).toBe(true);
  });
  it("uses the source's tab slugs", () => {
    expect([readinessTabSlug("demandSupply"), readinessTabSlug("fde")]).toEqual([
      "demand-supply",
      "fde",
    ]);
  });
});

describe("capabilities", () => {
  it("reads each capability once, in import order, without pooled or excluded rows", () => {
    const rows = readinessCapabilities(
      data([
        capability("beta", 9, 9, { sort_order: 2 }),
        capability("alpha", 9, 9, { sort_order: 1 }),
        capability("alpha", 9, 9, { sort_order: 1 }),
        capability("out", 9, 9, { readiness_scope: "out_of_scope" }),
        row({ _pooled: true, skill_name: "Other" }),
        row({ skill_name: "no key" }),
      ]),
    );
    expect(rows.map((item) => item.values.skill_name)).toEqual(["no key", "alpha", "beta"]);
  });
  it("ranks by demand, then the lower score, then the name, and keeps eight", () => {
    const rows = [
      capability("small", 6, 9),
      capability("hidden", 3, 9),
      capability("b", 9, 9),
      capability("a", 9, 9),
      capability("weak", 9, 9, { readiness_score: 10 }),
      capability("unscored", 9, 9, { readiness_score: null }),
      ...["x", "y", "z"].map((name) => capability(name, 5, 9)),
    ];
    expect(topByDemand(rows).map((item) => item.values.skill_name)).toEqual([
      "weak",
      "a",
      "b",
      "unscored",
      "small",
      "x",
      "y",
      "z",
    ]);
  });
  it("orders gaps widest first and keeps withheld and unscored capabilities last", () => {
    const gaps = capabilityGaps([
      capability("met", 9, 9, { readiness_score: 90 }),
      capability("hidden", 3, 9),
      capability("unscored", 9, 9, { readiness_score: null }),
      capability("wide", 9, 9, { readiness_score: 20 }),
      capability("no target", 9, 9, { target_readiness_score: null }),
    ]);
    expect(gaps.map(({ label, gap, hidden }) => [label, gap, hidden])).toEqual([
      ["wide", 60, false],
      ["met", 0, false],
      ["hidden", null, true],
      ["unscored", null, false],
    ]);
  });
});

describe("hero decisions", () => {
  it("names the widest gap, or says that every capability meets its target", () => {
    const below = data([capability("a", 9, 9), capability("b", 9, 9, { readiness_score: 20 })]);
    below.slices.dashboard_learning_capability_rollup = [row({})];
    expect(readinessDecisions(below)).toEqual({
      executive: "focus",
      sponsor: { capability: "b", current: 20, target: 80 },
      actionable: true,
      learning: true,
    });
    const met = data([
      capability("a", 9, 9, { readiness_score: 95 }),
      capability("c", 9, 9, { readiness_score: null }),
    ]);
    expect(readinessDecisions(met)).toMatchObject({ executive: "scale", sponsor: "met" });
  });
  it("decides nothing without a measured capability", () => {
    expect(readinessDecisions(emptyReadiness())).toEqual({
      executive: null,
      sponsor: null,
      actionable: false,
      learning: false,
    });
  });
});

describe("capability panels", () => {
  it("orders the comparison by the difference in mix and flags withheld sides", () => {
    const rows = capabilityComparison([
      capability("even", 50, 50, { recommended_action: "Monitor" }),
      capability("short", 90, 10),
      capability("hidden", 3, 40),
    ]);
    expect(rows.map((item) => item.label)).toEqual(["short", "hidden", "even"]);
    expect(rows[1]).toMatchObject({ demand: null, demandHidden: true, supply: 40 });
  });
  it("reads depth from people against postings and never from a withheld count", () => {
    const rows = [
      capability("healthy", 10, 20),
      capability("watch", 100, 70),
      capability("risk", 100, 30),
      capability("hidden", 100, 4),
    ];
    expect(
      capabilityDepth(rows).map(({ label, deep, adequate, tier }) => [label, deep, adequate, tier]),
    ).toEqual([
      ["watch", 70, 30, "watch"],
      ["risk", 30, 70, "risk"],
      ["healthy", 100, 0, "healthy"],
    ]);
  });
  it("shares specialists only when both counts are visible", () => {
    expect(
      specialistShares([
        capability("a", 9, 20, { specialist_supply: 5 }),
        capability("b", 9, 40, { specialist_supply: 3 }),
        capability("c", 9, 50, { specialist_supply: 10 }),
      ]),
    ).toEqual({
      rows: [
        { label: "c", share: 20 },
        { label: "a", share: 25 },
      ],
      of: 3,
    });
  });
  it("withholds a country total with a withheld part, so the part cannot be worked out", () => {
    const { summary, leaves, of } = peerBenchmark(
      {
        SG: [
          capability("a", 9, 20, { specialist_supply: 5, ready_depth: 7.5 }),
          capability("a", 9, 20, { specialist_supply: 5, ready_depth: 7.5 }),
          capability("b", 9, 30, { specialist_supply: 10, ready_depth: 2 }),
        ],
        TH: [capability("a", 9, 60), capability("b", 9, 3)],
      },
      ["SG", "TH", "MY"],
    );
    expect(summary).toEqual([
      { country: "SG", reported: true, mapped: 50, depth: 9.5, specialistShare: 30 },
      { country: "TH", reported: true, mapped: null, depth: null, specialistShare: null },
      { country: "MY", reported: false, mapped: null, depth: null, specialistShare: null },
    ]);
    expect(leaves).toEqual([
      { country: "SG", label: "a", value: 20 },
      { country: "TH", label: "a", value: 60 },
      { country: "SG", label: "b", value: 30 },
    ]);
    expect(of).toBe(2);
  });
  it("plots evidence only when its age and confidence are known", () => {
    const scored = { evidence_freshness_days: 30, evidence_confidence_score: 60 };
    expect(
      evidencePoints([
        capability("a", 9, 9, { ...scored, low_signal_count: 2 }),
        capability("b", 9, 9),
      ]),
    ).toEqual([{ label: "a", x: 30, y: 60, z: null, sizeHidden: true, group: "" }]);
  });
  it("sorts and trims the ranked slices, leaving pooled and small rows out", () => {
    const source = emptyReadiness();
    source.slices.agg_career_level_readiness = [
      row({ band: "Analyst", people: 9, ready_depth: 4 }),
      row({ band: "Manager", people: 3, ready_depth: 8 }),
    ];
    source.slices.agg_skill_breadth = [
      row({ bucket: "11+", people: 50 }),
      row({ bucket: "1", people: 9 }),
      row({ bucket: "2", people: 4 }),
      row({ bucket: "Other (<5 each)", people: 9, _pooled: true }),
      row({ bucket: "unknown", people: 9 }),
    ];
    source.slices.agg_capability_adjacency = [
      row({ source: "a", target: "b", people: 6 }),
      row({ source: "b", target: "c", people: 8 }),
    ];
    source.slices.agg_skills_at_risk = [row({ capability: "a", at_risk_people: 12 })];
    source.slices.agg_evidence_source_mix = [row({ evidence_type: "assessed", people: 12 })];
    expect(careerBands(source)).toEqual([
      { label: "Manager", value: 8, people: null },
      { label: "Analyst", value: 4, people: 9 },
    ]);
    expect(breadthBuckets(source).map((item) => item.label)).toEqual(["1", "11+"]);
    expect(adjacencyPairs(source).map((item) => item.label)).toEqual(["b → c", "a → b"]);
    expect(capabilityHolders(source)).toMatchObject({ rows: [{ label: "a", value: 12 }], of: 1 });
    expect(evidenceMix(source)).toMatchObject({
      rows: [{ label: "assessed", value: 12 }],
      complete: true,
    });
    for (const left of [{ people: 3 }, { people: 9, _pooled: true }]) {
      const partial = { ...source, slices: { ...source.slices } };
      partial.slices.agg_evidence_source_mix = [
        ...source.slices.agg_evidence_source_mix,
        row({ evidence_type: "self_reported", ...left }),
      ];
      expect(evidenceMix(partial)).toMatchObject({ rows: [{ value: 12 }], complete: false });
    }
  });
  it("pairs capabilities with scopes and leaves unknown pairs empty", () => {
    const source = data([
      capability("a", 9, 9),
      capability("b", 9, 9, { readiness_scope: "out_of_scope" }),
      row({ skill_name: "c" }),
    ]);
    const matrix = scopeMatrix(source);
    expect(matrix.columns).toEqual(["included", "out_of_scope"]);
    expect(matrix.rows.map((item) => item.label)).toEqual(["a", "b", "c"]);
    expect(matrix.cell("A", "included")?.values.skill_name).toBe("a");
    expect(matrix.cell("A", "out_of_scope")).toBeUndefined();
    expect(outOfScopeRows(source)).toHaveLength(1);
  });
  it("turns source keys into labels and leaves labels alone", () => {
    expect(
      ["APPLIED_AI", "out_of_scope", "included", "Cloud engineering"].map(readableLabel),
    ).toEqual(["Applied AI", "Out Of Scope", "Included", "Cloud engineering"]);
  });
});

describe("readiness flow", () => {
  it("adds visible people along the chain and counts the rows it leaves out", () => {
    const step = { proficiency_level: "Expert", specialisation_status: "Specialist" };
    const { nodes, links, withheld } = readinessFlow(
      data([
        capability("Cloud", 9, 9, { ...step, people_count: 10, recommended_action: "Hire" }),
        capability("Cloud", 9, 9, { ...step, people_count: 6, recommended_action: "Build" }),
        capability("Cloud", 9, 9, { ...step, people_count: 2 }),
      ]),
      (stage, value) => `${stage}:${value}`,
    );
    expect(withheld).toBe(1);
    expect(nodes.map(({ name }) => name)).toEqual([
      "domain:cloudPlatform",
      "capability:Cloud",
      "proficiency:Expert",
      "status:Specialist",
      "action:Hire",
      "action:Build",
    ]);
    expect(links.map(({ value }) => value)).toEqual([16, 16, 16, 10, 6]);
  });
  it("falls back to the core domain", () => {
    expect([flowDomain("Data Science"), flowDomain("Leadership")]).toEqual(["dataAi", "core"]);
  });
});

describe("learning", () => {
  const learning = (rows: ReadinessRow[]) => {
    const source = emptyReadiness();
    source.slices.dashboard_learning_capability_rollup = rows;
    return learningCoverage(source);
  };
  const category = (label: string, enrolments: number, review: string) =>
    row({
      capability_category: label,
      enrolment_count: enrolments,
      capability_confidence: "High",
      capability_review_status: review,
    });
  it("adds rows of a category, states unmapped enrolments apart and withholds partial sums", () => {
    const coverage = learning([
      category("Cloud", 10, "auto"),
      category("Cloud", 20, "auto"),
      category("Data", 40, "auto"),
      category("Risk", 9, "manual"),
      category("Risk", 2, "manual"),
      category("Design", 6, ""),
      category("Low Signal Unmapped", 12, "auto"),
      category("Unknown", 30, "auto"),
      row({ enrolment_count: 7 }),
      row({ _pooled: true, enrolment_count: 99 }),
    ]);
    expect(coverage.categories.map(({ label, enrolments }) => [label, enrolments])).toEqual([
      ["Data", 40],
      ["Cloud", 30],
      ["Design", 6],
      ["Risk", null],
    ]);
    expect(coverage).toMatchObject({ unmapped: 49, withheld: 1, usualReview: "auto" });
    expect(coverage.categories[0]!.confidence).toBe("high");
  });
  it("gives no unmapped total when a part of it is withheld, and zero when nothing is unmapped", () => {
    const unknown = [category("Unknown", 3, "auto"), category("Unmapped", 40, "auto")];
    expect(learning(unknown).unmapped).toBeNull();
    expect(learning([category("Cloud", 10, "auto")]).unmapped).toBe(0);
  });
  it("names no usual review state without one", () => {
    expect(learning([]).usualReview).toBeNull();
  });

  const day = (date: string, completions: number, hours: number | null = 2) =>
    row({ completion_day: date, completions, distinct_learners: 6, total_hours: hours });
  it("keeps visible dated days in order and says when some are left out", () => {
    const rows = [day("2026-03-03", 9), day("2026-03-01", 7)];
    expect(learningDays(rows)).toMatchObject({
      days: [{ date: "2026-03-01" }, { date: "2026-03-03" }],
      partial: false,
    });
    expect(learningDays([...rows, day("2026-03-04", 3), day("Other", 30)])).toMatchObject({
      days: [{}, {}],
      partial: true,
    });
  });
  it("adds completions and hours per week and month, never distinct learners", () => {
    const { days } = learningDays([
      day("2026-03-01", 7),
      day("2026-03-02", 9),
      day("2026-03-08", 5, null),
      day("2026-04-01", 6),
    ]);
    expect(learningPeriods(days, "day")).toEqual(days);
    expect(learningPeriods(days, "week")).toEqual([
      { date: "2026-02-23", completions: 7, learners: null, hours: 2 },
      { date: "2026-03-02", completions: 14, learners: null, hours: null },
      { date: "2026-03-30", completions: 6, learners: null, hours: 2 },
    ]);
    expect(learningPeriods(days, "month").map((item) => [item.date, item.completions])).toEqual([
      ["2026-03", 21],
      ["2026-04", 6],
    ]);
  });
  it("marks only approved or validated insights as done", () => {
    const states = ["Approved", "needs review", "not validated", "validated by owner", "approved"];
    expect(
      validationCheckpoints(
        states.map((reviewState) => ({ headline: reviewState, reviewState }) as never),
      ).map((item) => item.validated),
    ).toEqual([true, false, false, true]);
  });
});
