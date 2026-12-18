/**
 * Betty Phase 3 — talent spine, reconciliations, affordability, channel
 * routing, briefs, sign-off queue and agent status (issue #387).
 *
 * SYNTHETIC ONLY. There is no Phase 3 backend or Tables source yet, so
 * `fetchBettyPhase3` serves the invented fixture below and the page labels
 * it as synthetic in a banner that cannot be dismissed. Every account,
 * skill and figure here is made up; person references are pseudonymised
 * role titles, and there are no payroll or compensation fields.
 *
 * When a real source lands, replace the body of `fetchBettyPhase3` with a
 * Tables/backend read (see ./tables-source.ts and ./api.ts for the existing
 * pattern) and flip `dataSource` — the component already renders the
 * provenance (`source`, `extractDate`, `ownerRole`) carried on every row,
 * and the placeholder flag on affordability lines whose revenue extract
 * has not landed.
 */

export type Phase3Provenance = {
  /** Source system label key under `betty.phase3.sources`. */
  source: "ap27" | "atp" | "scheduling" | "mms" | "revenue" | "spine";
  extractDate: string;
  /** Accountable role, never a person name in this public repo. */
  ownerRole: string;
};

export type Phase3SpineLine = Phase3Provenance & {
  spineLineId: string;
  account: string;
  rp: string;
  skill: string;
  month: string;
  ambitionFte: number;
  atpFte: number;
  openRoles: number;
  bookedFte: number;
  joinState: "matched" | "unmatched" | "quarantined";
};

export type Phase3ReconciliationId = "revenueToAtp" | "ambitionToRp" | "capabilityToRp";

export type Phase3Reconciliation = Phase3Provenance & {
  id: Phase3ReconciliationId;
  rp: string;
  month: string;
  leftFte: number;
  rightFte: number;
  unmatchedFte: number;
  exceptions: number;
};

export type Phase3AffordabilityLine = Phase3Provenance & {
  rp: string;
  month: string;
  revenueGrowthPct: number;
  affordableFte: number;
  ambitionFte: number;
  atpFte: number;
  /** True until the Finance-owned revenue extract lands; flagged in the UI. */
  placeholder: boolean;
};

export type Phase3Channel = "reskill" | "internal" | "contractor" | "externalHire" | "unrouted";

export type Phase3RoutingRole = Phase3Provenance & {
  roleId: string;
  account: string;
  rp: string;
  skill: string;
  channel: Phase3Channel;
  ageingDays: number;
  /** Rationale key under `betty.phase3.routing.rationale`. */
  rationale: "adjacentBench" | "exactBench" | "spike" | "headroom" | "blocked";
};

export type Phase3Brief = {
  audience: "rpLeads" | "engineLeads" | "tscFinance" | "cgLeads" | "scouts" | "planningLead";
  state: "draft" | "issued";
  placeholderAffordability: boolean;
  pendingSignOffs: number;
  ruleSetVersion: string;
};

export type Phase3SignOffItem = {
  submissionId: string;
  rp: string;
  cycle: string;
  revision: number;
  state: "draft" | "inReview" | "signedOff" | "changesRequested";
  totalAtpFte: number;
  /** Role keys under `betty.phase3.signOff.roles` still to sign. */
  missingRoles: Array<"rpLead" | "engineLead" | "tscFinance" | "cgLead">;
  snapshotHash: string;
};

export type Phase3AgentStatus = {
  agent:
    | "orchestrator"
    | "talentPlanning"
    | "affordability"
    | "channelRouting"
    | "briefs"
    | "reconciliation";
  state: "ok" | "exceptions" | "placeholder" | "notRun";
  lastRun: string | null;
  exceptions: number;
  ownerRole: string;
};

export type Phase3Data = {
  dataSource: { type: "synthetic"; label: string };
  generatedAt: string;
  loadId: string;
  loadReport: { received: number; accepted: number; quarantined: number; unmatchedJoinPct: number };
  spine: Phase3SpineLine[];
  reconciliations: Phase3Reconciliation[];
  affordability: Phase3AffordabilityLine[];
  routing: Phase3RoutingRole[];
  briefs: Phase3Brief[];
  signOffQueue: Phase3SignOffItem[];
  agents: Phase3AgentStatus[];
};

/** Variance % as defined by the reconciliations spec: (left - right) / max(|right|, epsilon). */
export function phase3VariancePct(left: number, right: number): number {
  return ((left - right) / Math.max(Math.abs(right), Number.EPSILON)) * 100;
}

/** Default reconciliation tolerance from the spec; breaches need owner sign-off. */
export const PHASE3_TOLERANCE_PCT = 1;

export function phase3WithinTolerance(row: Phase3Reconciliation): boolean {
  return Math.abs(phase3VariancePct(row.leftFte, row.rightFte)) <= PHASE3_TOLERANCE_PCT;
}

/** Affordable headroom against ambition; negative is a shortfall. */
export function phase3HeadroomFte(row: Phase3AffordabilityLine): number {
  return row.affordableFte - row.ambitionFte;
}

/** Share of routed roles that took a build/internal channel before buy. */
export function phase3ReskillBeforeBuyPct(roles: Phase3RoutingRole[]): number | null {
  const routed = roles.filter((role) => role.channel !== "unrouted");
  if (routed.length === 0) return null;
  const buildFirst = routed.filter(
    (role) => role.channel === "reskill" || role.channel === "internal",
  ).length;
  return (buildFirst / routed.length) * 100;
}

const PROVENANCE = {
  extractDate: "2026-12-01",
  // i18n-exempt: synthetic fixture owner role, replaced by the live payload
  ownerRole: "Planning lead (synthetic)", // i18n-exempt: synthetic fixture label
} as const;

/**
 * Invented SAP/Oracle pilot-shaped fixture. Account and skill names are
 * deliberately generic so nothing here can be mistaken for client data.
 */
export const PHASE3_SYNTHETIC_FIXTURE: Phase3Data = {
  // i18n-exempt: synthetic fixture label; the banner copy itself is in the catalog
  dataSource: { type: "synthetic", label: "Synthetic fixture — no live source connected" },
  generatedAt: "2026-12-17T00:00:00+08:00",
  loadId: "synthetic-load-001",
  loadReport: { received: 128, accepted: 119, quarantined: 9, unmatchedJoinPct: 4.7 },
  spine: [
    {
      ...PROVENANCE,
      source: "spine",
      spineLineId: "spine-001",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account A (synthetic)",
      rp: "SAP",
      skill: "Skill A (synthetic)", // i18n-exempt: synthetic fixture label
      month: "2027-02",
      ambitionFte: 42,
      atpFte: 40,
      openRoles: 6,
      bookedFte: 31,
      joinState: "matched",
    },
    {
      ...PROVENANCE,
      source: "spine",
      spineLineId: "spine-002",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account B (synthetic)",
      rp: "SAP",
      skill: "Skill B (synthetic)", // i18n-exempt: synthetic fixture label
      month: "2027-02",
      ambitionFte: 18,
      atpFte: 12,
      openRoles: 4,
      bookedFte: 7,
      joinState: "unmatched",
    },
    {
      ...PROVENANCE,
      source: "spine",
      spineLineId: "spine-003",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account C (synthetic)",
      rp: "Oracle",
      skill: "Skill C (synthetic)", // i18n-exempt: synthetic fixture label
      month: "2027-02",
      ambitionFte: 25,
      atpFte: 25,
      openRoles: 3,
      bookedFte: 19,
      joinState: "matched",
    },
    {
      ...PROVENANCE,
      source: "spine",
      spineLineId: "spine-004",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account D (synthetic)",
      rp: "Oracle",
      skill: "Skill D (synthetic)", // i18n-exempt: synthetic fixture label
      month: "2027-03",
      ambitionFte: 9,
      atpFte: 0,
      openRoles: 0,
      bookedFte: 0,
      joinState: "quarantined",
    },
  ],
  reconciliations: [
    {
      ...PROVENANCE,
      source: "revenue",
      id: "revenueToAtp",
      rp: "SAP",
      month: "2027-02",
      leftFte: 38,
      rightFte: 52,
      unmatchedFte: 6,
      exceptions: 3,
    },
    {
      ...PROVENANCE,
      source: "ap27",
      id: "ambitionToRp",
      rp: "SAP",
      month: "2027-02",
      leftFte: 60,
      rightFte: 52,
      unmatchedFte: 6,
      exceptions: 2,
    },
    {
      ...PROVENANCE,
      source: "scheduling",
      id: "capabilityToRp",
      rp: "Oracle",
      month: "2027-02",
      // Within the 1% tolerance: the one reconciliation that needs no sign-off.
      leftFte: 25.2,
      rightFte: 25,
      unmatchedFte: 0,
      exceptions: 0,
    },
  ],
  affordability: [
    {
      ...PROVENANCE,
      source: "revenue",
      rp: "SAP",
      month: "2027-02",
      revenueGrowthPct: 9,
      affordableFte: 38,
      ambitionFte: 60,
      atpFte: 52,
      placeholder: true,
    },
    {
      ...PROVENANCE,
      source: "revenue",
      rp: "Oracle",
      month: "2027-02",
      revenueGrowthPct: 6,
      affordableFte: 27,
      ambitionFte: 25,
      atpFte: 25,
      placeholder: true,
    },
  ],
  routing: [
    {
      ...PROVENANCE,
      source: "scheduling",
      roleId: "role-synth-001",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account A (synthetic)",
      rp: "SAP",
      skill: "Skill A (synthetic)", // i18n-exempt: synthetic fixture label
      channel: "reskill",
      ageingDays: 12,
      rationale: "adjacentBench",
    },
    {
      ...PROVENANCE,
      source: "scheduling",
      roleId: "role-synth-002",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account C (synthetic)",
      rp: "Oracle",
      skill: "Skill C (synthetic)", // i18n-exempt: synthetic fixture label
      channel: "internal",
      ageingDays: 5,
      rationale: "exactBench",
    },
    {
      ...PROVENANCE,
      source: "scheduling",
      roleId: "role-synth-003",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account B (synthetic)",
      rp: "SAP",
      skill: "Skill B (synthetic)", // i18n-exempt: synthetic fixture label
      channel: "contractor",
      ageingDays: 34,
      rationale: "spike",
    },
    {
      ...PROVENANCE,
      source: "scheduling",
      roleId: "role-synth-004",
      // i18n-exempt: synthetic fixture account/skill names
      account: "Account B (synthetic)",
      rp: "SAP",
      skill: "Skill B (synthetic)", // i18n-exempt: synthetic fixture label
      channel: "unrouted",
      ageingDays: 67,
      rationale: "blocked",
    },
  ],
  briefs: [
    {
      audience: "rpLeads",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 2,
      ruleSetVersion: "rules-synthetic-v1",
    },
    {
      audience: "engineLeads",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 1,
      ruleSetVersion: "rules-synthetic-v1",
    },
    {
      audience: "tscFinance",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 1,
      ruleSetVersion: "rules-synthetic-v1",
    },
    {
      audience: "cgLeads",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 0,
      ruleSetVersion: "rules-synthetic-v1",
    },
    {
      audience: "scouts",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 0,
      ruleSetVersion: "rules-synthetic-v1",
    },
    {
      audience: "planningLead",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 3,
      ruleSetVersion: "rules-synthetic-v1",
    },
  ],
  signOffQueue: [
    {
      submissionId: "atp-synth-sap-2027-02",
      rp: "SAP",
      cycle: "2027-02",
      revision: 2,
      state: "inReview",
      totalAtpFte: 52,
      missingRoles: ["tscFinance", "cgLead"],
      snapshotHash: "synthetic-hash-001",
    },
    {
      submissionId: "atp-synth-oracle-2027-02",
      rp: "Oracle",
      cycle: "2027-02",
      revision: 1,
      state: "draft",
      totalAtpFte: 25,
      missingRoles: ["rpLead", "engineLead", "tscFinance"],
      snapshotHash: "synthetic-hash-002",
    },
  ],
  agents: [
    // i18n-exempt: synthetic fixture owner roles, replaced by the live payload
    {
      agent: "orchestrator",
      state: "exceptions",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 5,
      ownerRole: "Planning lead (synthetic)", // i18n-exempt: synthetic fixture label
    },
    {
      agent: "talentPlanning",
      state: "ok",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 0,
      ownerRole: "RP lead (synthetic)", // i18n-exempt: synthetic fixture label
    },
    {
      agent: "affordability",
      state: "placeholder",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 1,
      ownerRole: "TSC / Finance (synthetic)",
    },
    {
      agent: "channelRouting",
      state: "exceptions",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 1,
      ownerRole: "Engine lead (synthetic)", // i18n-exempt: synthetic fixture label
    },
    {
      agent: "briefs",
      state: "ok",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 0,
      ownerRole: "Planning lead (synthetic)", // i18n-exempt: synthetic fixture label
    },
    {
      agent: "reconciliation",
      state: "exceptions",
      lastRun: "2026-12-17T00:00:00+08:00",
      exceptions: 5,
      ownerRole: "Planning lead (synthetic)", // i18n-exempt: synthetic fixture label
    },
  ],
};

/**
 * Phase 3 data for the page. Synthetic fixture until a spine source is
 * wired; async so the hook and component keep the same shape as every
 * other Betty module (Tables-backed fetchers in ./api.ts, ./planning.ts).
 */
export async function fetchBettyPhase3(): Promise<Phase3Data> {
  return PHASE3_SYNTHETIC_FIXTURE;
}
