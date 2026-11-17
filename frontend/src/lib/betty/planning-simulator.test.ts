import { describe, expect, it } from "vitest";
import {
  computeScenarioOutcomes,
  type ScenarioAssumptions,
  type ScenarioLevers,
} from "./planning-simulator";

type Action = Parameters<typeof computeScenarioOutcomes>[0];

const balanced: ScenarioLevers = { build: 40, buy: 30, borrow: 15, rent: 10, bot: 5 };
const assumptions: ScenarioAssumptions = {
  horizon: "12 months",
  country: "SG",
  attrition: 0,
  leadTime: 0,
  confidence: "Medium",
};

/** One Cloud cluster with 100 open roles and 50% readiness, unless overridden. */
function scenario(overrides: Partial<Action> = {}): Action {
  return {
    allocationRows: [],
    gapFunnelRows: [],
    pyramidRows: [],
    quadrantRows: [["Cloud", "SG", 100, 50]],
    demandBasis: "pipeline-coverage",
    ...overrides,
  };
}

describe("scenario simulator", () => {
  it("computes the balanced Cloud scenario from demand, supply and lever shares", () => {
    const result = computeScenarioOutcomes(scenario(), balanced, assumptions);
    expect(result.quadrantPoints).toEqual([{ label: "Cloud", demand: 101, supply: 60 }]);
    expect(result.evidenceBasis).toBe("pipeline-coverage");
    expect(result.estimateDefinition).toContain("not confirmed placements");
    expect(result.coveragePct).toBe(59);
    expect(result.riskLevel).toBe("Medium");
    expect(result.demandGap).toBe(101);
    expect(result.baselineDemand).toBe(100);
    expect(result.rolesFilled).toBe(60);
    expect(result.residualGap).toBe(41);
    expect(result.averageTimeToFillWeeks).toBe(11);
    expect(result.leverContributions).toEqual([
      { label: "Build", count: 22 },
      { label: "Buy", count: 20 },
      { label: "Borrow", count: 10 },
      { label: "Rent", count: 6 },
      { label: "Bot", count: 2 },
    ]);
    expect(result.evidenceAvailable).toBe(true);
    expect(result.budgetEvidenceAvailable).toBe(false);
    expect(result.costDelta).toBe(0);
    expect(result.costPerRole).toBe(0);
    expect(result.budgetBaseline).toEqual([{ q: "No budget rows", value: 0 }]);
    expect(result.budgetByQuarter).toEqual([{ q: "No budget rows", value: 0 }]);
    expect(result.funnelStages).toEqual([{ label: "No live rows", count: 0 }]);
    expect(result.pyramidRows).toEqual([]);
  });

  it("moves the rounding drift onto the largest lever, even when a later lever leads", () => {
    const levers = { build: 10, buy: 60, borrow: 10, rent: 10, bot: 10 };
    const result = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 40, 100]] }),
      levers,
      assumptions,
    );
    expect(result.rolesFilled).toBe(40);
    expect(result.leverContributions).toEqual([
      { label: "Build", count: 3 },
      { label: "Buy", count: 26 },
      { label: "Borrow", count: 4 },
      { label: "Rent", count: 4 },
      { label: "Bot", count: 3 },
    ]);
    expect(result.averageTimeToFillWeeks).toBe(9.4);
  });

  it("keeps rounded lever contributions as they are when they already sum to roles filled", () => {
    const levers = { build: 10, buy: 60, borrow: 10, rent: 10, bot: 10 };
    const result = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 10, 100]] }),
      levers,
      assumptions,
    );
    expect(result.rolesFilled).toBe(10);
    expect(result.leverContributions.map((row) => row.count)).toEqual([1, 6, 1, 1, 1]);
  });

  it("gives no lever contributions when no lever carries weight", () => {
    const result = computeScenarioOutcomes(
      scenario(),
      { build: 0, buy: 0, borrow: 0, rent: 0, bot: 0 },
      assumptions,
    );
    expect(result.rolesFilled).toBe(48);
    expect(result.coveragePct).toBe(48);
    expect(result.riskLevel).toBe("High");
    expect(result.leverContributions).toEqual([]);
    expect(result.averageTimeToFillWeeks).toBe(0);
  });

  it("reports no contributions and no cost per role when nothing can be filled", () => {
    const result = computeScenarioOutcomes(
      scenario({
        quadrantRows: [["Cloud", "SG", 100, 0]],
        budgetRows: [["Q1 FY27", 1000]],
      }),
      balanced,
      assumptions,
    );
    expect(result.rolesFilled).toBe(0);
    expect(result.residualGap).toBe(101);
    expect(result.coveragePct).toBe(0);
    expect(result.riskLevel).toBe("High");
    expect(result.leverContributions).toEqual([]);
    expect(result.costDelta).toBe(1045);
    expect(result.costPerRole).toBe(0);
    expect(result.budgetByQuarter).toEqual([{ q: "Q1 FY27", value: 1045 }]);
  });

  it("reports no evidence when every quadrant row is refused", () => {
    const refused: Action["quadrantRows"] = [
      ["", "SG", 10, 50],
      ["No live rows", "SG", 10, 50],
      ["No governed data", "SG", 10, 50],
      ["Cloud", "SG", "n/a", 50],
      ["Cloud", "SG", -1, 50],
      ["Cloud", "SG", 10, "n/a"],
      ["Cloud", "SG", 10, -1],
      ["Cloud", "SG", 10, 101],
      [],
    ];
    const result = computeScenarioOutcomes(
      scenario({ quadrantRows: refused }),
      balanced,
      assumptions,
    );
    expect(result.quadrantPoints).toEqual([{ label: "No live rows", demand: 0, supply: 0 }]);
    expect(result.evidenceAvailable).toBe(false);
    expect(result.demandGap).toBe(0);
    expect(result.baselineDemand).toBe(0);
    expect(result.rolesFilled).toBe(0);
    expect(result.residualGap).toBe(0);
    expect(result.averageTimeToFillWeeks).toBe(0);
    expect(result.coveragePct).toBe(0);
    expect(result.riskLevel).toBe("High");
    expect(result.leverContributions).toEqual([]);
  });

  it("accepts zero and full readiness and reads comma-grouped counts", () => {
    const result = computeScenarioOutcomes(
      scenario({
        quadrantRows: [
          ["Zero", "SG", 0, 0],
          ["Full", "SG", 10, 100],
          ["Comma", "SG", "1,200", "50"],
        ],
      }),
      balanced,
      assumptions,
    );
    expect(result.quadrantPoints).toEqual([
      { label: "Zero", demand: 0, supply: 0 },
      { label: "Full", demand: 10, supply: 10 },
      { label: "Comma", demand: 1212, supply: 724 },
    ]);
  });

  it("caps candidate supply at open demand only on the pipeline basis", () => {
    const quadrantRows: Action["quadrantRows"] = [["Cloud", "SG", 10, 100]];
    const capped = computeScenarioOutcomes(scenario({ quadrantRows }), balanced, assumptions);
    expect(capped.quadrantPoints).toEqual([{ label: "Cloud", demand: 10, supply: 10 }]);
    expect(capped.coveragePct).toBe(100);

    const uncapped = computeScenarioOutcomes(
      scenario({ quadrantRows, demandBasis: undefined }),
      balanced,
      assumptions,
    );
    expect(uncapped.quadrantPoints).toEqual([{ label: "Cloud", demand: 10, supply: 12 }]);
    expect(uncapped.coveragePct).toBe(100);
    expect(uncapped.riskLevel).toBe("Low");
    expect(uncapped).not.toHaveProperty("evidenceBasis");
    expect(uncapped).not.toHaveProperty("estimateDefinition");
  });

  it("shows the no-gap funnel only on a non-pipeline basis that already covers demand", () => {
    const funnel: Action["gapFunnelRows"] = [["Sourced", 40]];
    const covered = computeScenarioOutcomes(
      scenario({
        quadrantRows: [["Cloud", "SG", 10, 100]],
        gapFunnelRows: funnel,
        demandBasis: undefined,
      }),
      balanced,
      assumptions,
    );
    expect(covered.funnelStages).toEqual([{ label: "No gap", count: 100 }]);

    const short = computeScenarioOutcomes(
      scenario({ gapFunnelRows: funnel, demandBasis: undefined }),
      balanced,
      assumptions,
    );
    expect(short.funnelStages).toEqual([{ label: "Sourced", count: 40 }]);

    const pipeline = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 10, 100]], gapFunnelRows: funnel }),
      balanced,
      assumptions,
    );
    expect(pipeline.funnelStages).toEqual([{ label: "Sourced", count: 40 }]);
  });

  it("scales supply by the country multiplier, and an unlisted country is neutral", () => {
    const base = scenario({ demandBasis: undefined });
    const sg = computeScenarioOutcomes(base, balanced, assumptions);
    const th = computeScenarioOutcomes(base, balanced, { ...assumptions, country: "TH" });
    expect(sg.quadrantPoints).toEqual([{ label: "Cloud", demand: 101, supply: 60 }]);
    expect(th.quadrantPoints).toEqual([{ label: "Cloud", demand: 101, supply: 58 }]);
  });

  const horizons: Array<[string, number]> = [
    ["9 months", 55],
    ["  18 MONTHS ", 72],
    ["1 month", 43],
    ["60 months", 106],
    ["next quarter", 60],
  ];
  it.each(horizons)("reads horizon %s into the candidate supply", (horizon, supply) => {
    const base = scenario({ demandBasis: undefined });
    const result = computeScenarioOutcomes(base, balanced, { ...assumptions, horizon });
    expect(result.quadrantPoints).toEqual([{ label: "Cloud", demand: 101, supply }]);
  });

  it("applies attrition and lead time to demand and supply, and to the risk penalty", () => {
    const result = computeScenarioOutcomes(scenario(), balanced, {
      ...assumptions,
      attrition: 10,
      leadTime: 10,
    });
    expect(result.quadrantPoints).toEqual([{ label: "Cloud", demand: 94, supply: 48 }]);
    expect(result.baselineDemand).toBe(100);
    expect(result.demandGap).toBe(94);
    expect(result.rolesFilled).toBe(48);
    expect(result.residualGap).toBe(46);
    expect(result.coveragePct).toBe(51);
    expect(result.riskLevel).toBe("High");
  });

  it("rates a fully covered demand Low risk once the High confidence bonus applies", () => {
    const result = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 100, 100]] }),
      balanced,
      { ...assumptions, confidence: "High" },
    );
    expect(result.quadrantPoints).toEqual([{ label: "Cloud", demand: 101, supply: 101 }]);
    expect(result.coveragePct).toBe(100);
    expect(result.riskLevel).toBe("Low");
    expect(result.residualGap).toBe(0);
  });

  it("projects each pyramid band with the upper and lower growth rates", () => {
    const result = computeScenarioOutcomes(
      scenario({
        pyramidRows: [
          ["MD", 110],
          ["Senior Manager", 200],
          ["Manager", 400],
        ],
      }),
      balanced,
      assumptions,
    );
    expect(result.pyramidRows).toEqual([
      { label: "MD", current: 110, projected: 135 },
      { label: "Senior Manager", current: 200, projected: 245 },
      { label: "Manager", current: 400, projected: 472 },
    ]);
  });

  it("keeps pyramid bands at their current counts when no demand can be filled", () => {
    const pyramidRows: Action["pyramidRows"] = [["MD", 110]];
    const expected = [{ label: "MD", current: 110, projected: 110 }];
    const noEvidence = computeScenarioOutcomes(
      scenario({ quadrantRows: [], pyramidRows }),
      balanced,
      assumptions,
    );
    const noGap = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 0, 50]], pyramidRows }),
      balanced,
      assumptions,
    );
    const noFill = computeScenarioOutcomes(
      scenario({ quadrantRows: [["Cloud", "SG", 100, 0]], pyramidRows }),
      balanced,
      assumptions,
    );
    expect(noEvidence.pyramidRows).toEqual(expected);
    expect(noGap.pyramidRows).toEqual(expected);
    expect(noFill.pyramidRows).toEqual(expected);
  });

  it("reads at most six pyramid bands and keeps only labelled, positive counts", () => {
    const result = computeScenarioOutcomes(
      scenario({
        pyramidRows: [
          ["", 10],
          ["No live rows", 10],
          ["Analyst", "n/a"],
          ["Associate"],
          ["Consultant", "1,200"],
          [],
          ["Seventh", 500],
        ],
      }),
      balanced,
      assumptions,
    );
    expect(result.pyramidRows).toEqual([{ label: "Consultant", current: 1200, projected: 1470 }]);
  });

  it("prices each budget quarter with the lever cost index and divides by roles filled", () => {
    const result = computeScenarioOutcomes(
      scenario({
        budgetRows: [
          ["Q1 FY27", 1000],
          ["Q2 FY27", "3,000"],
          ["", 500],
          ["Q3 FY27", 0],
          ["Q4 FY27", "n/a"],
          ["Q5 FY27", -10],
          ["Q6 FY27"],
          [],
        ],
      }),
      balanced,
      assumptions,
    );
    expect(result.budgetEvidenceAvailable).toBe(true);
    expect(result.budgetBaseline).toEqual([
      { q: "Q1 FY27", value: 1000 },
      { q: "Q2 FY27", value: 3000 },
    ]);
    expect(result.budgetByQuarter).toEqual([
      { q: "Q1 FY27", value: 1045 },
      { q: "Q2 FY27", value: 3135 },
    ]);
    expect(result.costDelta).toBe(4180);
    expect(result.costPerRole).toBe(69.7);
  });

  it("keeps at most eight budget quarters", () => {
    const budgetRows = Array.from({ length: 9 }, (_, index) => [`Q${index + 1}`, index + 1]);
    const result = computeScenarioOutcomes(scenario({ budgetRows }), balanced, assumptions);
    expect(result.budgetBaseline).toHaveLength(8);
    expect(result.budgetBaseline.at(-1)).toEqual({ q: "Q8", value: 8 });
  });

  it("floors each budget quarter at one and rounds cost per role to zero at zero levers", () => {
    const result = computeScenarioOutcomes(
      scenario({ budgetRows: [["Q1 FY27", 1000]] }),
      { build: 0, buy: 0, borrow: 0, rent: 0, bot: 0 },
      assumptions,
    );
    expect(result.rolesFilled).toBe(48);
    expect(result.budgetByQuarter).toEqual([{ q: "Q1 FY27", value: 1 }]);
    expect(result.costDelta).toBe(1);
    expect(result.costPerRole).toBe(0);
  });

  it("reads funnel counts leniently and keeps at most six stages", () => {
    const result = computeScenarioOutcomes(
      scenario({
        gapFunnelRows: [
          ["Sourced", 40],
          ["Interviewing", "12"],
          ["Offer", "n/a"],
          [],
          ["Hired", "1,200"],
          ["Onboarded", 5],
          ["Extra", 9],
        ],
      }),
      balanced,
      assumptions,
    );
    expect(result.funnelStages).toEqual([
      { label: "Sourced", count: 40 },
      { label: "Interviewing", count: 12 },
      { label: "Offer", count: 0 },
      { label: "Stage", count: 0 },
      { label: "Hired", count: 1200 },
      { label: "Onboarded", count: 5 },
    ]);
  });
});
