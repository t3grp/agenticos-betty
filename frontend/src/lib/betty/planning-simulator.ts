// Frozen Betty d4f90ae: source simulator formulas. Inputs are safe aggregate cells only.
export type ScenarioAssumptions = {
  horizon: string;
  country: string;
  attrition: number;
  leadTime: number;
  confidence: "High" | "Medium" | "Low";
};

export type ScenarioLevers = {
  build: number;
  buy: number;
  borrow: number;
  rent: number;
  bot: number;
};

export type ScenarioLeverContribution = {
  label: "Build" | "Buy" | "Borrow" | "Rent" | "Bot";
  count: number;
};

export type ScenarioPyramidRow = {
  label: string;
  current: number;
  projected: number;
};

export type ScenarioOutcome = {
  evidenceBasis?: "pipeline-coverage";
  estimateDefinition?: string;
  quadrantPoints: Array<{ label: string; demand: number; supply: number }>;
  funnelStages: Array<{ label: string; count: number }>;
  budgetByQuarter: Array<{ q: string; value: number }>;
  budgetBaseline: Array<{ q: string; value: number }>;
  coveragePct: number;
  costDelta: number;
  riskLevel: "Low" | "Medium" | "High";
  evidenceAvailable: boolean;
  budgetEvidenceAvailable: boolean;
  /** Unadjusted demand before scenario attrition and lead-time factors. */
  baselineDemand: number;
  demandGap: number;
  rolesFilled: number;
  residualGap: number;
  averageTimeToFillWeeks: number;
  costPerRole: number;
  leverContributions: ScenarioLeverContribution[];
  pyramidRows: ScenarioPyramidRow[];
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function toNumber(value: unknown, fallback = 0) {
  const parsed = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

const HORIZON_MONTHS: Record<string, number> = {
  "3 months": 3,
  "6 months": 6, // i18n-exempt: horizon key matched against source data, not UI copy
  "9 months": 9,
  "12 months": 12,
  "24 months": 24,
  "36 months": 36,
};

const SCENARIO_COUNTRY_MULTIPLIERS: Record<string, number> = {
  SG: 1.04,
  MY: 0.98,
  PH: 0.97,
  IN: 1.0,
};

const SCENARIO_CONFIDENCE_MULTIPLIERS: Record<"High" | "Medium" | "Low", number> = {
  High: 1.05,
  Medium: 1.0,
  Low: 0.94,
};

const SCENARIO_RISK_PENALTY: Record<"High" | "Medium" | "Low", number> = {
  High: -8,
  Medium: 0,
  Low: 14,
};

const SCENARIO_LEVER_KEYS = ["build", "buy", "borrow", "rent", "bot"] as const;

const SCENARIO_LEVER_ASSUMPTIONS = {
  build: { label: "Build", supply: 0.003, leadWeeks: 16, fill: 0.7 },
  buy: { label: "Buy", supply: 0.002, leadWeeks: 10, fill: 0.88 },
  borrow: { label: "Borrow", supply: 0.0015, leadWeeks: 4, fill: 0.92 },
  rent: { label: "Rent", supply: 0.0005, leadWeeks: 6, fill: 0.82 },
  bot: { label: "Bot", supply: 0.0025, leadWeeks: 8, fill: 0.6 },
} as const;

export function computeScenarioOutcomes(
  action: {
    allocationRows: Array<(string | number)[]>;
    budgetRows?: Array<(string | number)[]>;
    gapFunnelRows: Array<(string | number)[]>;
    pyramidRows: Array<(string | number)[]>;
    quadrantRows: Array<(string | number)[]>;
    demandBasis?: "pipeline-coverage";
  },
  levers: ScenarioLevers,
  assumptions: ScenarioAssumptions,
): ScenarioOutcome {
  // The producer already groups the long tail; every supplied cluster must
  // contribute to the country totals and projected chart.
  const quadrantRows = action.quadrantRows.flatMap((row) => {
    const label = String(row[0] ?? "").trim();
    const openRoles = Number(String(row[2] ?? "").replace(/,/g, ""));
    const supplyReadiness = Number(String(row[3] ?? "").replace(/,/g, ""));
    if (
      !label ||
      /^no (?:live|governed)(?: data| rows?| row\(s\))?$/i.test(label) ||
      !Number.isFinite(openRoles) ||
      openRoles < 0 ||
      !Number.isFinite(supplyReadiness) ||
      supplyReadiness < 0 ||
      supplyReadiness > 100
    ) {
      return [];
    }

    return [
      {
        label,
        demand: openRoles,
        // The producer supplies readiness as a percentage; nearest-role rounding
        // keeps the chart and coverage calculations dimensionally consistent.
        supply: Math.round((openRoles * supplyReadiness) / 100),
      },
    ];
  });

  const budgetBaseline = (action.budgetRows ?? []).slice(0, 8).flatMap((row) => {
    const q = String(row[0] ?? "").trim();
    const value = Number(String(row[1] ?? "").replace(/,/g, ""));
    return q && Number.isFinite(value) && value > 0 ? [{ q, value }] : [];
  });

  const funnelRows = action.gapFunnelRows.slice(0, 6).map((row) => ({
    label: String(row[0] ?? "Stage"),
    count: toNumber(row[1], 0),
  }));

  const countryMultiplier = SCENARIO_COUNTRY_MULTIPLIERS[assumptions.country] ?? 1;
  const confidenceMultiplier = SCENARIO_CONFIDENCE_MULTIPLIERS[assumptions.confidence];
  const horizonMonths = clamp(parseHorizonMonths(assumptions.horizon), 3, 36);
  const horizonMultiplier = 0.65 + horizonMonths / 30;
  const leadTimeDemandFactor = 1 - Math.min(0.35, assumptions.leadTime * 0.015);
  const leadTimeSupplyFactor = 1 - Math.min(0.4, assumptions.leadTime * 0.02);

  const leverSupplyFactor =
    1 +
    (levers.build * 0.003 +
      levers.buy * 0.002 +
      levers.borrow * 0.0015 +
      levers.rent * 0.0005 +
      levers.bot * 0.0025 -
      0.115);

  const attritionDemandFactor = 1 + assumptions.attrition / 100;

  const adjustedQuadrantRows = quadrantRows.map((row) => {
    const demand = Math.max(
      0,
      Math.round(row.demand * attritionDemandFactor * leadTimeDemandFactor * 1.01),
    );
    const supply = Math.max(
      0,
      Math.round(
        row.supply *
          countryMultiplier *
          confidenceMultiplier *
          leadTimeSupplyFactor *
          leverSupplyFactor *
          horizonMultiplier,
      ),
    );
    return {
      label: row.label,
      demand,
      // Candidate coverage is a subset of open demand, even after scenario
      // adjustments. Cap per cluster before computing country totals.
      supply: action.demandBasis === "pipeline-coverage" ? Math.min(demand, supply) : supply,
    };
  });

  const demandTotal = adjustedQuadrantRows.reduce((sum, row) => sum + toNumber(row.demand, 0), 0);
  const supplyTotal = adjustedQuadrantRows.reduce((sum, row) => sum + toNumber(row.supply, 0), 0);
  const coverageRatio = demandTotal ? clamp(supplyTotal / demandTotal, 0, 2) : 0;
  const coveragePct = Math.round(Math.min(100, Math.max(0, coverageRatio * 100)));
  const funnelDisplayRows =
    action.demandBasis !== "pipeline-coverage" && coverageRatio >= 1
      ? // i18n-exempt: Frozen model sentinel; native views consume numeric outcomes only.
        [{ label: "No gap", count: 100 }]
      : funnelRows;

  const riskPenalty =
    SCENARIO_RISK_PENALTY[assumptions.confidence] +
    assumptions.leadTime * 1.4 +
    assumptions.attrition * 0.9;
  const riskAdjustedCoverage = Math.round(coveragePct - riskPenalty);
  const riskLevel =
    riskAdjustedCoverage >= 74 ? "Low" : riskAdjustedCoverage >= 52 ? "Medium" : "High";

  const evidenceAvailable = quadrantRows.length > 0;
  const budgetEvidenceAvailable = budgetBaseline.length > 0;
  const demandGap = evidenceAvailable ? demandTotal : 0;
  const baselineDemand = evidenceAvailable
    ? quadrantRows.reduce((sum, row) => sum + toNumber(row.demand, 0), 0)
    : 0;
  const rolesFilled = evidenceAvailable
    ? Math.min(demandTotal, Math.max(0, Math.round(supplyTotal)))
    : 0;
  const residualGap = Math.max(0, demandGap - rolesFilled);
  const averageTimeToFillWeeks = evidenceAvailable
    ? round(
        Object.entries(SCENARIO_LEVER_ASSUMPTIONS).reduce(
          (sum, [key, assumption]) =>
            sum + (levers[key as keyof ScenarioLevers] / 100) * assumption.leadWeeks,
          0,
        ),
        1,
      )
    : 0;
  const costIndex =
    (levers.build * 0.8 +
      levers.buy * 1.35 +
      levers.borrow * 1.15 +
      levers.rent * 1.2 +
      levers.bot * 0.55) /
    100;
  const budgetByQuarter = budgetBaseline.map((row) => ({
    q: row.q,
    value: Math.max(1, Math.round(row.value * costIndex)),
  }));
  const costDelta = budgetEvidenceAvailable
    ? budgetByQuarter.reduce((total, row) => total + row.value, 0)
    : 0;
  const costPerRole =
    budgetEvidenceAvailable && rolesFilled > 0 ? round(costDelta / rolesFilled, 1) : 0;

  const contributionWeights = SCENARIO_LEVER_KEYS.map((key) => ({
    key,
    weight: levers[key] * SCENARIO_LEVER_ASSUMPTIONS[key].fill,
  }));
  const contributionWeightTotal = contributionWeights.reduce((sum, row) => sum + row.weight, 0);
  const leverContributions =
    evidenceAvailable && rolesFilled > 0 && contributionWeightTotal > 0
      ? contributionWeights.map(({ key, weight }) => ({
          label: SCENARIO_LEVER_ASSUMPTIONS[key].label,
          count: Math.round((rolesFilled * weight) / contributionWeightTotal),
        }))
      : [];
  const contributionDrift =
    rolesFilled - leverContributions.reduce((sum, row) => sum + row.count, 0);
  if (leverContributions.length && contributionDrift) {
    const largest = leverContributions.reduce((lead, row) => (row.count > lead.count ? row : lead));
    largest.count += contributionDrift;
  }

  const pyramidSourceRows = action.pyramidRows.slice(0, 6).flatMap((row) => {
    const label = String(row[0] ?? "").trim();
    const current = Number(String(row[1] ?? "").replace(/,/g, ""));
    return label &&
      !/^no (?:live|governed)(?: data| rows?| row\(s\))?$/i.test(label) &&
      Number.isFinite(current) &&
      current > 0
      ? [{ label, current }]
      : [];
  });
  const pyramidMidpoint = Math.ceil(pyramidSourceRows.length / 2);
  const pyramidRows = pyramidSourceRows.map((row, index) => {
    if (!evidenceAvailable || demandGap <= 0 || rolesFilled <= 0) {
      return { ...row, projected: row.current };
    }

    const growthMix =
      index < pyramidMidpoint
        ? (levers.buy + levers.borrow) / 100
        : (levers.build + levers.bot) / 100;
    const growthRate = index < pyramidMidpoint ? 0.5 : 0.4;
    return {
      ...row,
      projected: Math.round(row.current * (1 + growthMix * growthRate)),
    };
  });

  return {
    ...(action.demandBasis
      ? {
          evidenceBasis: action.demandBasis,
          // Preserve this definition in tool responses as well as the visible UI.
          // i18n-exempt: Frozen model metadata; no raw model prose is rendered.
          estimateDefinition:
            // i18n-exempt: Frozen model metadata; no raw model prose is rendered.
            "Supply and rolesFilled represent estimated roles with pipeline candidates under the selected scenario assumptions, not confirmed placements or ready capacity.",
        }
      : {}),
    quadrantPoints: adjustedQuadrantRows.length
      ? adjustedQuadrantRows
      : // i18n-exempt: Frozen model sentinel, excluded from native views without evidence.
        [{ label: "No live rows", demand: 0, supply: 0 }],
    // i18n-exempt: Frozen model sentinel, excluded from native views without evidence.
    funnelStages: funnelRows.length ? funnelDisplayRows : [{ label: "No live rows", count: 0 }],
    budgetByQuarter: budgetEvidenceAvailable
      ? budgetByQuarter
      : // i18n-exempt: Frozen model sentinel, excluded from native views without budget evidence.
        [{ q: "No budget rows", value: 0 }],
    // i18n-exempt: Frozen model sentinel, excluded from native views without budget evidence.
    budgetBaseline: budgetEvidenceAvailable ? budgetBaseline : [{ q: "No budget rows", value: 0 }],
    coveragePct,
    costDelta,
    riskLevel,
    evidenceAvailable,
    budgetEvidenceAvailable,
    baselineDemand,
    demandGap,
    rolesFilled,
    residualGap,
    averageTimeToFillWeeks,
    costPerRole,
    leverContributions,
    pyramidRows,
  };
}

function parseHorizonMonths(value: string) {
  const normalized = value.trim().toLowerCase();
  const exact = Object.entries(HORIZON_MONTHS).find(
    ([key]) => key.toLowerCase() === normalized,
  )?.[1];
  if (exact) {
    return exact;
  }

  const fallback = Number(normalized.match(/(\d+)/)?.[1]);
  return Number.isFinite(fallback) ? fallback : 12;
}

function round(value: number, places: number) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}
