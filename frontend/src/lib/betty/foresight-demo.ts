export const FORESIGHT_ADOPTION_LEVELS = [10, 20, 30, 40, 50] as const;

export type ForesightActionId = "reskill" | "hire" | "borrow" | "gap";

export type ForesightAction = {
  id: ForesightActionId;
  owner: string;
  deadline: string;
  progress: number;
  outcome: string;
};

export type ForesightPlan = "balanced" | "temporary";

export type ForesightScenario = {
  adoption: number;
  demand: number;
  ready: number;
  reskill: number;
  hire: number;
  borrow: number;
  capacity: number;
  residual: number;
  baselineEmployees: number;
  transferredEmployees: number;
  projectedEmployees: number;
  readinessScore: number;
  readinessTarget: number;
  totalCost: number;
  plan: ForesightPlan;
  leadTimeMonths: number;
  countsWithheld: boolean;
};

export type ForesightPlanScenarios = Record<ForesightPlan, ForesightScenario>;

const LIMITS = { ready: 18, reskill: 20, hire: 14, borrow: 10 } as const;
const UNIT_COST = { ready: 0, reskill: 6000, hire: 25000, borrow: 12000 } as const;
const MONTHS_TO_CAPACITY = { ready: 0, reskill: 3, hire: 4, borrow: 1 } as const;

/** All inputs are a visible synthetic planning fixture; no Betty data is read. */
export function calculateForesightScenario(
  adoption: number,
  plan: ForesightPlan = "balanced",
): ForesightScenario {
  const demand = Math.round(adoption * 1.5);
  let ready: number;
  let reskill: number;
  let hire: number;
  let borrow: number;

  if (plan === "balanced") {
    ready = Math.min(LIMITS.ready, Math.round(demand * 0.4));
    reskill = Math.min(LIMITS.reskill, Math.round(demand * 0.27));
    hire = Math.min(LIMITS.hire, Math.round(demand * 0.22));
    let remaining = Math.max(0, demand - ready - reskill - hire);
    borrow = Math.min(LIMITS.borrow, remaining);
    remaining -= borrow;

    const extraReskill = Math.min(LIMITS.reskill - reskill, remaining);
    reskill += extraReskill;
    remaining -= extraReskill;
    const extraHire = Math.min(LIMITS.hire - hire, remaining);
    hire += extraHire;
    remaining -= extraHire;
    const extraReady = Math.min(LIMITS.ready - ready, remaining);
    ready += extraReady;
  } else {
    ready = Math.min(LIMITS.ready, demand);
    reskill = Math.min(LIMITS.reskill, Math.max(0, demand - ready));
    borrow = Math.min(LIMITS.borrow, Math.max(0, demand - ready - reskill));
    hire = Math.min(LIMITS.hire, Math.max(0, demand - ready - reskill - borrow));
  }

  const capacity = ready + reskill + hire + borrow;
  const residual = Math.max(0, demand - capacity);
  const counts = [demand, ready, reskill, hire, borrow, capacity, residual];
  const countsWithheld = counts.some((value) => value > 0 && value < 5);
  const transferredEmployees = ready + reskill;
  const projectedEmployees = 120 + hire;
  const leadTimeMonths = Math.max(
    ready > 0 ? MONTHS_TO_CAPACITY.ready : 0,
    reskill > 0 ? MONTHS_TO_CAPACITY.reskill : 0,
    hire > 0 ? MONTHS_TO_CAPACITY.hire : 0,
    borrow > 0 ? MONTHS_TO_CAPACITY.borrow : 0,
  );
  return {
    adoption,
    demand,
    ready,
    reskill,
    hire,
    borrow,
    capacity,
    residual,
    baselineEmployees: 120,
    transferredEmployees,
    projectedEmployees,
    readinessScore: countsWithheld ? 0 : Math.min(80, 55 + Math.round(reskill * 0.8)),
    readinessTarget: 80,
    totalCost: countsWithheld
      ? 0
      : reskill * UNIT_COST.reskill + hire * UNIT_COST.hire + borrow * UNIT_COST.borrow,
    plan,
    leadTimeMonths,
    countsWithheld,
  };
}

/** Suppress both options together if either plan contains a 1–4 FTE figure. */
export function calculateForesightPlanScenarios(adoption: number): ForesightPlanScenarios {
  const balanced = calculateForesightScenario(adoption, "balanced");
  const temporary = calculateForesightScenario(adoption, "temporary");
  const countsWithheld = balanced.countsWithheld || temporary.countsWithheld;
  return {
    balanced: { ...balanced, countsWithheld },
    temporary: { ...temporary, countsWithheld },
  };
}

export function displayedForesightCount(value: number, scenario: ForesightScenario): number | null {
  return scenario.countsWithheld || (value > 0 && value < 5) ? null : value;
}

export function foresightLimits() {
  return LIMITS;
}
