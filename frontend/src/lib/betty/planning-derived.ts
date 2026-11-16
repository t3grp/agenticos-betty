import { marketNumber, type MarketRow } from "./market";
import { readinessNumber, readinessWithheld } from "./readiness";
import { allocateJoiners, privateEstimates, type LeverMix, type PlanningData } from "./planning";
import { computeScenarioOutcomes, type ScenarioAssumptions } from "./planning-simulator";

const cell = (key: string, label: string, count: number, metric?: string): MarketRow => ({
  key,
  withheld: false,
  values: { label, count, unit: "count", metric },
});
export function planningJoiners(data: PlanningData): number | null {
  const row = data.slices.atpKpis?.find(
    // i18n-exempt: Imported ATP metric key, not UI copy.
    (row) => row.values.metric === "Total Joiners" && row.values.period === "FY27",
  );
  return row ? marketNumber(row, "count", true) : null;
}

/** Withheld inputs never enter arithmetic or become a partial country total. */
export function derivedPlanning(
  data: PlanningData,
  mix: LeverMix | null,
  joiners: number | null,
  assumptions: ScenarioAssumptions,
): PlanningData {
  const result = { ...data, slices: { ...data.slices } };
  result.slices.joinerFlow = mix && joiners !== null ? allocateJoiners(mix, joiners) : [];
  const kpi = (metric: string) =>
    data.slices.atpKpis?.find(
      (row) => row.values.metric === metric && row.values.period === "FY27",
    );
  // i18n-exempt: Imported ATP metric key, not UI copy.
  // i18n-exempt: Imported ATP metric key, not UI copy.
  const totalExit = kpi("Total Attrition");
  // i18n-exempt: Imported ATP metric key, not UI copy.
  const voluntaryExit = kpi("Voluntary Attrition");
  const totalCount = totalExit ? marketNumber(totalExit, "count", true) : null;
  const voluntaryCount = voluntaryExit ? marketNumber(voluntaryExit, "count", true) : null;
  result.slices.exitMix =
    totalCount !== null && voluntaryCount !== null && totalCount - voluntaryCount >= 5
      ? [
          {
            key: "voluntary",
            withheld: false,
            values: {
              label: "voluntary",
              value: (voluntaryCount / totalCount) * 100,
              unit: "percent",
            },
          },
          {
            key: "involuntary",
            withheld: false,
            values: {
              label: "involuntary",
              value: ((totalCount - voluntaryCount) / totalCount) * 100,
              unit: "percent",
            },
          },
        ]
      : [];
  // i18n-exempt: Imported ATP metric key, not UI copy.
  const ending = kpi("Ending FTE");
  const endCount = ending ? marketNumber(ending, "count", true) : null;
  const approvedJoiners = planningJoiners(data);
  result.slices.bridge =
    endCount !== null && approvedJoiners !== null
      ? privateEstimates([
          cell("carried", "carried", Math.max(0, endCount - approvedJoiners)),
          cell("new", "new", approvedJoiners),
        ])
      : [];
  result.slices.skillsNeeded = [
    ...new Map(
      data.skills.slices.dashboard_skills_readiness_rollup.map((row) => [
        String(row.values.capability_key ?? row.values.skill_name),
        row,
      ]),
    ).values(),
  ].flatMap((row) => {
    const supply = readinessNumber(row, "mapped_supply");
    const demand = readinessNumber(row, "market_demand");
    const gap = readinessNumber(row, "demand_gap");
    if (
      supply === null ||
      demand === null ||
      gap === null ||
      readinessWithheld(row, "mapped_supply") ||
      readinessWithheld(row, "market_demand") ||
      readinessWithheld(row, "demand_gap")
    )
      return [];
    return [cell(row.key, String(row.values.skill_name), Math.max(0, gap))];
  });
  result.slices.skillsNeeded = privateEstimates(result.slices.skillsNeeded);
  const clusters = data.demand.slices.clusterGap ?? [];
  const complete =
    clusters.length > 0 &&
    clusters.every(
      (row) =>
        marketNumber(row, "open_roles", true) !== null &&
        marketNumber(row, "with_pipeline", true) !== null &&
        marketNumber(row, "coverage_percent") !== null,
    );
  result.slices.candidateCoverage = complete
    ? privateEstimates(
        clusters.map((row) =>
          cell(
            row.key,
            String(row.values.skill_cluster),
            marketNumber(row, "with_pipeline", true)!,
          ),
        ),
      )
    : [];
  if (!mix || !complete) return result;
  // i18n-exempt: Frozen source career data keys and their ordering.
  const order = ["MD", "Senior Manager", "Manager", "Consultant", "Analyst", "Associate"];
  const normalize = (value: unknown) => {
    const label = String(value).trim();
    if (/^((betty|accenture) leadership|md|director|senior director|exec)/i.test(label))
      return "MD";
    // i18n-exempt: Frozen source career normalization, not UI copy.
    return /^senior mgr$/i.test(label) ? "Senior Manager" : label;
  };
  const pyramid = (data.slices.currentPyramid ?? [])
    .map((row) => ({ ...row, values: { ...row.values, label: normalize(row.values.label) } }))
    .sort((left, right) => {
      const l = order.indexOf(left.values.label);
      const r = order.indexOf(right.values.label);
      return (l < 0 ? order.length : l) - (r < 0 ? order.length : r);
    });
  const completePyramid = pyramid.every((row) => marketNumber(row, "count", true) !== null);
  const outcomes = computeScenarioOutcomes(
    {
      allocationRows: [],
      gapFunnelRows: [],
      demandBasis: "pipeline-coverage",
      quadrantRows: clusters.map((row) => [
        String(row.values.skill_cluster),
        assumptions.country,
        marketNumber(row, "open_roles", true)!,
        marketNumber(row, "coverage_percent")!,
      ]),
      pyramidRows: completePyramid
        ? pyramid.map((row) => [String(row.values.label), marketNumber(row, "count", true)!])
        : [],
    },
    mix,
    assumptions,
  );
  result.slices.scenarioKpis = [
    ...privateEstimates([cell("roles", "estimatedRoles", outcomes.rolesFilled)]),
    {
      key: "lead",
      withheld: false,
      values: { label: "weightedLead", value: outcomes.averageTimeToFillWeeks, unit: "weeks" },
    },
    {
      key: "cost",
      withheld: false,
      values: { label: "scenarioCost", value: null, unit: "decimal" },
    },
  ];
  result.slices.scenarioFulfillment = privateEstimates([
    ...outcomes.leverContributions.map((row) =>
      cell(row.label, row.label.toLowerCase(), row.count),
    ),
    cell("residual", "withoutCandidates", outcomes.residualGap),
  ]);
  result.slices.scenarioContributions = privateEstimates(
    outcomes.leverContributions.map((row) => cell(row.label, row.label.toLowerCase(), row.count)),
  );
  result.slices.scenarioDemand = privateEstimates(
    outcomes.quadrantPoints.map((row) => cell(row.label, row.label, row.demand)),
  );
  result.slices.scenarioPyramid = privateEstimates(
    outcomes.pyramidRows.map((row) => cell(row.label, row.label, row.projected)),
  );
  return result;
}
