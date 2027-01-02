import { describe, expect, it } from "vitest";
import type { MarketData, MarketRow } from "./market";
import {
  hasCountryEvidence,
  marketVerdict,
  notStatedShare,
  postingTotals,
  quarterTrend,
  rankRows,
  ratePercent,
  reviewScore,
  reviewSegment,
  sectorDemand,
  talentFlow,
  titleReviewsHidden,
  titleWorkLife,
} from "./market-view";

const row = (values: Record<string, unknown>, key = JSON.stringify(values)): MarketRow => ({
  key,
  withheld: false,
  values,
});
const flow = (name: string, direction: string, count: number | null, net: number | null) =>
  row({ company_name: name, flow_direction: direction, flow_count: count, net_change: net });
const data = (slices: Record<string, unknown[]>): MarketData => ({
  snapshot: null,
  slices: Object.fromEntries(
    Object.entries(slices).map(([key, rows]) => [
      key,
      rows.map((values) => row(values as Record<string, unknown>)),
    ]),
  ),
});

describe("market figures", () => {
  it("reads stored survey fractions as percentages, and leaves percentages alone", () => {
    expect(ratePercent(row({ metric_value: 0.425 }), "metric_value")).toBe(42.5);
    expect(ratePercent(row({ metric_value: 1 }), "metric_value")).toBe(100);
    expect(ratePercent(row({ metric_value: 42.5 }), "metric_value")).toBe(42.5);
    expect(ratePercent(undefined, "metric_value")).toBeNull();
  });

  it("reads a ratio as a fraction at any size, so growth above 100% keeps its scale", () => {
    const trend = row({ up: 1.2, down: -0.05 });
    expect(ratePercent(trend, "up", "ratio")).toBe(120);
    expect(ratePercent(trend, "down", "ratio")).toBe(-5);
  });

  it("ranks largest first, then remainders, then withheld figures without their value", () => {
    const ranked = rankRows(
      [
        row({ name: "Low", n: 12 }),
        row({ name: "unknown", n: 90 }),
        row({ name: "Small", n: 3 }),
        row({ label: "Other", n: 40, _pooled: true }),
        row({ name: "Gone", n: null, _withheld_fields: ["n"] }),
        row({ name: "Missing", n: null, _withheld_fields: [] }),
        row({ name: "High", n: 55 }),
      ],
      "name",
      { field: "n" },
    );
    expect(ranked.map((item) => [item.label, item.value])).toEqual([
      ["High", 55],
      ["Low", 12],
      ["unknown", 90],
      ["", 40],
      ["Small", null],
      ["Gone", null],
    ]);
  });

  it("withholds a rating whose review count is withheld", () => {
    const views = [row({ title: "A", rating: 3.4, n: 2 }), row({ title: "B", rating: 3.9, n: 20 })];
    const ranked = rankRows(views, "title", { field: "rating", kind: "value", countField: "n" });
    expect(ranked.map((item) => item.value)).toEqual([3.9, null]);
  });

  it("counts postings that state no attribute only when every part is visible", () => {
    const rank = (rows: MarketRow[]) => rankRows(rows, "type", { field: "n" });
    const rows = [row({ type: "hybrid", n: 60 }), row({ type: "unknown", n: 40 })];
    expect(notStatedShare(rank(rows))).toEqual({ missing: 40, total: 100 });
    expect(notStatedShare(rank([...rows, row({ type: "remote", n: 2 })]))).toBeNull();
    expect(notStatedShare(rank(rows.slice(0, 1)))).toBeNull();
  });

  it("sums postings by sector and withholds a sector with a withheld part", () => {
    const totals = sectorDemand([
      row({ priority_sector: "A", posting_count: 30 }, "1"),
      row({ priority_sector: "A", posting_count: 10 }, "2"),
      row({ priority_sector: "B", posting_count: 50 }, "3"),
      row({ priority_sector: "B", posting_count: 2 }, "4"),
    ]);
    expect(totals.map((item) => [item.label, item.value])).toEqual([
      ["A", 40],
      ["B", null],
    ]);
  });
});

describe("talent flow", () => {
  it("splits each employer into arrivals and departures and folds the tail", () => {
    const { gained, lost, net, excluded, withheld } = talentFlow(
      [
        flow("A", "winning_from", 40, 25),
        flow("B", "losing_to", 50, -30),
        flow("C", "movement", 14, 0),
        flow("D", "winning_from", 20, 20),
      ],
      3,
    );
    expect(gained).toEqual({
      total: 94,
      entries: [
        { name: "A", count: 40, employers: 1 },
        { name: "B", count: 20, employers: 1 },
        { name: "", count: 34, employers: 2 },
      ],
    });
    expect(lost.entries.map(({ name, count }) => [name, count])).toEqual([
      ["B", 50],
      ["A", 15],
      ["C", 14],
    ]);
    expect(net.map(({ name, value }) => [name, value])).toEqual([
      ["A", 25],
      ["B", -30],
      ["C", 0],
      ["D", 20],
    ]);
    expect([excluded, withheld]).toEqual([0, false]);
  });

  it("never draws a derived side of one to four people, a small count or a pooled row", () => {
    const result = talentFlow([
      flow("A", "winning_from", 12, 9),
      flow("B", "losing_to", 3, -3),
      row({ label: "Other", flow_direction: "losing_to", flow_count: 12, _pooled: true }),
    ]);
    expect(result.gained.entries).toEqual([{ name: "A", count: 12, employers: 1 }]);
    expect(result.lost).toEqual({ total: 0, entries: [] });
    expect(result.withheld).toBe(true);
  });

  it("leaves out rows whose direction contradicts the net change", () => {
    const result = talentFlow([
      flow("A", "winning_from", 20, -5),
      flow("B", "sideways", 20, 5),
      flow("C", "winning_from", 10, null),
      flow("D", "movement", 0, 0),
    ]);
    expect(result.excluded).toBe(3);
    expect(result.gained.entries).toEqual([]);
  });
});

describe("employer reviews", () => {
  it("needs ten ratings for a score and twenty reviews for a current or former segment", () => {
    const scored = row({ overall_avg: 3.4, overall_count: 9 });
    expect(reviewScore(scored, "overall")).toEqual({ average: null, count: 9, hidden: false });
    expect(reviewScore(row({ overall_avg: 3.4, overall_count: 3 }), "overall").hidden).toBe(true);
    const rows = [
      row({ country_code: "SG", segment: "all", review_count: 12 }),
      row({ country_code: "SG", segment: "former", review_count: 19 }),
    ];
    expect(reviewSegment(rows, "SG", "all")).toBe(rows[0]);
    expect(reviewSegment(rows, "SG", "former")).toBeUndefined();
  });

  it("needs ten ratings for the work-life rating of a job title", () => {
    const title = (count: number | undefined) =>
      titleWorkLife(row({ average_work_life_balance_rating: 3.6, work_life_balance_count: count }));
    expect(title(10).average).toBe(3.6);
    expect(title(9)).toMatchObject({ average: null, hidden: false });
    expect(title(2)).toMatchObject({ average: null, hidden: true });
    expect(title(undefined).average).toBeNull();
  });

  it("withholds current and former reviews together when one of them is under five", () => {
    const hidden = (current: number, former: number) =>
      ["review_count", "current_review_count", "former_review_count"].map((field) =>
        titleReviewsHidden(
          row({
            review_count: current + former,
            current_review_count: current,
            former_review_count: former,
          }),
          field,
        ),
      );
    expect(hidden(40, 3)).toEqual([false, true, true]);
    expect(hidden(4, 40)).toEqual([false, true, true]);
    expect(hidden(40, 5)).toEqual([false, false, false]);
    expect(hidden(40, 0)).toEqual([false, false, false]);
  });

  it("puts every country on the latest twelve quarters and leaves thin quarters as gaps", () => {
    const quarter = (country: string, label: string, count: number) =>
      row({
        country_code: country,
        quarter: label,
        review_count: count,
        average_overall_rating: 3.5,
      });
    const { quarters, series } = quarterTrend([
      quarter("SG", "2026-Q3", 30),
      quarter("SG", "2026-Q2", 9),
      quarter("TH", "2020-Q1", 30),
    ]);
    expect([quarters.length, quarters[0], quarters.at(-1)]).toEqual([12, "2023 Q4", "2026 Q3"]);
    expect(series.map(({ country }) => country)).toEqual(["SG", "TH"]);
    expect(series[0]!.points.slice(-2).map((point) => point.average)).toEqual([null, 3.5]);
    expect(quarterTrend([])).toEqual({ quarters: [], series: [] });
  });
});

describe("page title", () => {
  it("leads with headcount, then open roles, the rating and the tightest skill", () => {
    const jobs = { open_job_count: 40, net_change: 0 };
    const reviews = { segment: "all", overall_avg: 3.5, overall_count: 120 };
    const skill = { skill_category: "Synthetic cloud", tension_score: 70 };
    const rest = { glassdoorSegments: [reviews], tensionScores: [skill] };
    const verdict = (slices: Record<string, unknown[]>) => marketVerdict(data(slices));
    expect(verdict({ workforceTrend: [{ net_change: -63 }], countryMetrics: [jobs] })).toEqual({
      kind: "fell",
      count: 63,
    });
    expect(verdict({ countryMetrics: [jobs], ...rest })).toEqual({ kind: "openJobs", count: 40 });
    expect(
      verdict({ countryMetrics: [{ net_change: 0, hire_count: 20, departure_count: 20 }] }).kind,
    ).toBe("flat");
    expect(verdict(rest)).toEqual({ kind: "rating", rating: 3.5, count: 120 });
    expect(verdict({ tensionScores: [skill] })).toEqual({
      kind: "tension",
      label: "Synthetic cloud",
      score: 70,
    });
    expect(verdict({}).kind).toBe("none");
  });

  it("reads the posting totals past a pooled row that only marks a withheld count", () => {
    const pooled = { _pooled: true, source_count: null, _withheld_fields: ["source_count"] };
    const totals = { posting_count: 360, source_count: null, _withheld_fields: ["source_count"] };
    expect(postingTotals(data({ postingKpis: [pooled, totals] }))?.values).toEqual(totals);
    expect(postingTotals(data({ postingKpis: [pooled] }))).toBeUndefined();
    expect(postingTotals(data({}))).toBeUndefined();
  });

  it("does not count other countries' reviews as evidence for this one", () => {
    expect(hasCountryEvidence(data({ glassdoorCountries: [{}] }))).toBe(false);
    expect(hasCountryEvidence(data({ postingKpis: [{}] }))).toBe(true);
  });
});
