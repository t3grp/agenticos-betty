export const FORESIGHT_ADOPTION_LEVELS = [10, 20, 30, 40, 50] as const;

export type ForesightActionId = "reskill" | "hire" | "borrow" | "gap";

export type ForesightAction = {
  id: ForesightActionId;
  owner: string;
  deadline: string;
  progress: number;
  outcome: string;
};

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
  countsWithheld: boolean;
};

const LIMITS = { ready: 18, reskill: 20, hire: 14, borrow: 10 } as const;

/** All inputs are a visible synthetic planning fixture; no Betty data is read. */
export function calculateForesightScenario(adoption: number): ForesightScenario {
  const demand = Math.round(adoption * 1.5);
  const ready = Math.min(LIMITS.ready, Math.round(demand * 0.4));
  let reskill = Math.min(LIMITS.reskill, Math.round(demand * 0.27));
  let hire = Math.min(LIMITS.hire, Math.round(demand * 0.22));
  let remaining = Math.max(0, demand - ready - reskill - hire);
  const borrow = Math.min(LIMITS.borrow, remaining);
  remaining -= borrow;

  const extraReskill = Math.min(LIMITS.reskill - reskill, remaining);
  reskill += extraReskill;
  remaining -= extraReskill;
  const extraHire = Math.min(LIMITS.hire - hire, remaining);
  hire += extraHire;
  remaining -= extraHire;
  const extraReady = Math.min(LIMITS.ready - ready, remaining);
  const finalReady = ready + extraReady;

  const capacity = finalReady + reskill + hire + borrow;
  const residual = Math.max(0, demand - capacity);
  const counts = [demand, finalReady, reskill, hire, borrow, capacity, residual];
  const countsWithheld = counts.some((value) => value > 0 && value < 5);
  const transferredEmployees = finalReady + reskill;
  const projectedEmployees = 120 + hire;
  return {
    adoption,
    demand,
    ready: finalReady,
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
    totalCost: countsWithheld ? 0 : reskill * 6000 + hire * 25000 + borrow * 12000,
    countsWithheld,
  };
}

export function displayedForesightCount(value: number, scenario: ForesightScenario): number | null {
  return scenario.countsWithheld || (value > 0 && value < 5) ? null : value;
}

export function foresightLimits() {
  return LIMITS;
}
