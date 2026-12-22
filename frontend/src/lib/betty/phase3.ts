import { apiClient } from "@/lib/api-client";

import { parsePhase3Envelope } from "./phase3-extensions";

/**
 * Betty Phase 3 — talent spine, reconciliations, affordability, channel
 * routing, briefs, sign-off queue and agent status (issue #387).
 *
 * SYNTHETIC ONLY. `fetchBettyPhase3` reads the backend synthetic
 * aggregate (`GET /betty/phase3/core/synthetic` through the platform
 * proxy), which computes all seven core views from the Phase 3 modules
 * behind the default-off `BETTY_PHASE3_SYNTHETIC_ENABLED` flag and the
 * `betty:view` gate. While that flag is off, the route is not wired, or
 * the answer is not the labelled synthetic envelope in the expected
 * shape, it falls back to the invented fixture below — and the page
 * banner says which of the two it is showing (`dataSource.origin`), in
 * a banner that cannot be dismissed. Either way every account, skill
 * and figure is made up; person references are pseudonymised role
 * titles, and there are no payroll or compensation fields.
 *
 * Fields no module computes (booked FTE per spine line, a placeholder
 * RP's ambition/ATP/growth) arrive as null and render as "not
 * computed", never as an invented figure.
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
  /** Null until a module computes booked FTE per spine line. */
  bookedFte: number | null;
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
  /** Null on a placeholder line: no revenue extract, no growth figure. */
  revenueGrowthPct: number | null;
  affordableFte: number;
  /** Null where no ambition/ATP line exists for the RP yet. */
  ambitionFte: number | null;
  atpFte: number | null;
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
  dataSource: {
    type: "synthetic";
    /** Backend module payload, or the labelled frontend fixture fallback. */
    origin: "backend" | "fixture";
    label: string;
  };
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

/** Affordable headroom against ambition; negative is a shortfall.
 * Null where the RP has no ambition line to measure against. */
export function phase3HeadroomFte(row: Phase3AffordabilityLine): number | null {
  return row.ambitionFte === null ? null : row.affordableFte - row.ambitionFte;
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
  dataSource: {
    type: "synthetic",
    origin: "fixture",
    label: "Synthetic fixture — backend synthetic API unavailable", // i18n-exempt: synthetic fixture label
  },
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

/* ------------------------------------------------------------------ */
/* Backend payload parsing                                             */
/*                                                                     */
/* The core aggregate is module-computed, but it still crosses the     */
/* wire as unknown JSON. Anything that is not the labelled synthetic   */
/* envelope carrying exactly this shape is refused and the labelled    */
/* fixture renders instead, so unlabelled or half-shaped data can      */
/* never reach the page wearing a synthetic banner.                    */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || isNumber(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

const SOURCES = ["ap27", "atp", "scheduling", "mms", "revenue", "spine"] as const;

function provenance(row: Record<string, unknown>): Phase3Provenance | null {
  if (!oneOf(row.source, SOURCES) || !isString(row.extractDate) || !isString(row.ownerRole)) {
    return null;
  }
  return { source: row.source, extractDate: row.extractDate, ownerRole: row.ownerRole };
}

function rows<T>(value: unknown, parse: (row: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: T[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const row = parse(item);
    if (row === null) return null;
    parsed.push(row);
  }
  return parsed;
}

/** The core aggregate payload, or null if it is not exactly Phase3Data. */
export function parsePhase3CoreData(payload: unknown): Phase3Data | null {
  if (!isRecord(payload)) return null;
  const dataSource = payload.dataSource;
  if (
    !isRecord(dataSource) ||
    dataSource.type !== "synthetic" ||
    dataSource.origin !== "backend" ||
    !isString(dataSource.label) ||
    !isString(payload.generatedAt) ||
    !isString(payload.loadId) ||
    !isRecord(payload.loadReport) ||
    !isNumber(payload.loadReport.received) ||
    !isNumber(payload.loadReport.accepted) ||
    !isNumber(payload.loadReport.quarantined) ||
    !isNumber(payload.loadReport.unmatchedJoinPct)
  ) {
    return null;
  }

  const spine = rows(payload.spine, (row) => {
    const base = provenance(row);
    if (
      base === null ||
      !isString(row.spineLineId) ||
      !isString(row.account) ||
      !isString(row.rp) ||
      !isString(row.skill) ||
      !isString(row.month) ||
      !isNumber(row.ambitionFte) ||
      !isNumber(row.atpFte) ||
      !isNumber(row.openRoles) ||
      !isNumberOrNull(row.bookedFte) ||
      !oneOf(row.joinState, ["matched", "unmatched", "quarantined"] as const)
    ) {
      return null;
    }
    return {
      ...base,
      spineLineId: row.spineLineId,
      account: row.account,
      rp: row.rp,
      skill: row.skill,
      month: row.month,
      ambitionFte: row.ambitionFte,
      atpFte: row.atpFte,
      openRoles: row.openRoles,
      bookedFte: row.bookedFte,
      joinState: row.joinState,
    };
  });
  const reconciliations = rows(payload.reconciliations, (row) => {
    const base = provenance(row);
    if (
      base === null ||
      !oneOf(row.id, ["revenueToAtp", "ambitionToRp", "capabilityToRp"] as const) ||
      !isString(row.rp) ||
      !isString(row.month) ||
      !isNumber(row.leftFte) ||
      !isNumber(row.rightFte) ||
      !isNumber(row.unmatchedFte) ||
      !isNumber(row.exceptions)
    ) {
      return null;
    }
    return {
      ...base,
      id: row.id,
      rp: row.rp,
      month: row.month,
      leftFte: row.leftFte,
      rightFte: row.rightFte,
      unmatchedFte: row.unmatchedFte,
      exceptions: row.exceptions,
    };
  });
  const affordability = rows(payload.affordability, (row) => {
    const base = provenance(row);
    if (
      base === null ||
      !isString(row.rp) ||
      !isString(row.month) ||
      !isNumberOrNull(row.revenueGrowthPct) ||
      !isNumber(row.affordableFte) ||
      !isNumberOrNull(row.ambitionFte) ||
      !isNumberOrNull(row.atpFte) ||
      !isBoolean(row.placeholder)
    ) {
      return null;
    }
    return {
      ...base,
      rp: row.rp,
      month: row.month,
      revenueGrowthPct: row.revenueGrowthPct,
      affordableFte: row.affordableFte,
      ambitionFte: row.ambitionFte,
      atpFte: row.atpFte,
      placeholder: row.placeholder,
    };
  });
  const routing = rows(payload.routing, (row) => {
    const base = provenance(row);
    if (
      base === null ||
      !isString(row.roleId) ||
      !isString(row.account) ||
      !isString(row.rp) ||
      !isString(row.skill) ||
      !oneOf(row.channel, [
        "reskill",
        "internal",
        "contractor",
        "externalHire",
        "unrouted",
      ] as const) ||
      !isNumber(row.ageingDays) ||
      !oneOf(row.rationale, [
        "adjacentBench",
        "exactBench",
        "spike",
        "headroom",
        "blocked",
      ] as const)
    ) {
      return null;
    }
    return {
      ...base,
      roleId: row.roleId,
      account: row.account,
      rp: row.rp,
      skill: row.skill,
      channel: row.channel,
      ageingDays: row.ageingDays,
      rationale: row.rationale,
    };
  });
  const briefs = rows(payload.briefs, (row) => {
    if (
      !oneOf(row.audience, [
        "rpLeads",
        "engineLeads",
        "tscFinance",
        "cgLeads",
        "scouts",
        "planningLead",
      ] as const) ||
      !oneOf(row.state, ["draft", "issued"] as const) ||
      !isBoolean(row.placeholderAffordability) ||
      !isNumber(row.pendingSignOffs) ||
      !isString(row.ruleSetVersion)
    ) {
      return null;
    }
    return {
      audience: row.audience,
      state: row.state,
      placeholderAffordability: row.placeholderAffordability,
      pendingSignOffs: row.pendingSignOffs,
      ruleSetVersion: row.ruleSetVersion,
    };
  });
  const signOffQueue = rows(payload.signOffQueue, (row) => {
    if (
      !isString(row.submissionId) ||
      !isString(row.rp) ||
      !isString(row.cycle) ||
      !isNumber(row.revision) ||
      !oneOf(row.state, ["draft", "inReview", "signedOff", "changesRequested"] as const) ||
      !isNumber(row.totalAtpFte) ||
      !Array.isArray(row.missingRoles) ||
      !row.missingRoles.every((role) =>
        oneOf(role, ["rpLead", "engineLead", "tscFinance", "cgLead"] as const),
      ) ||
      !isString(row.snapshotHash)
    ) {
      return null;
    }
    return {
      submissionId: row.submissionId,
      rp: row.rp,
      cycle: row.cycle,
      revision: row.revision,
      state: row.state,
      totalAtpFte: row.totalAtpFte,
      missingRoles: row.missingRoles as Phase3SignOffItem["missingRoles"],
      snapshotHash: row.snapshotHash,
    };
  });
  const agents = rows(payload.agents, (row) => {
    if (
      !oneOf(row.agent, [
        "orchestrator",
        "talentPlanning",
        "affordability",
        "channelRouting",
        "briefs",
        "reconciliation",
      ] as const) ||
      !oneOf(row.state, ["ok", "exceptions", "placeholder", "notRun"] as const) ||
      !(row.lastRun === null || isString(row.lastRun)) ||
      !isNumber(row.exceptions) ||
      !isString(row.ownerRole)
    ) {
      return null;
    }
    return {
      agent: row.agent,
      state: row.state,
      lastRun: row.lastRun,
      exceptions: row.exceptions,
      ownerRole: row.ownerRole,
    };
  });

  if (
    spine === null ||
    reconciliations === null ||
    affordability === null ||
    routing === null ||
    briefs === null ||
    signOffQueue === null ||
    agents === null
  ) {
    return null;
  }
  return {
    dataSource: { type: "synthetic", origin: "backend", label: dataSource.label },
    generatedAt: payload.generatedAt,
    loadId: payload.loadId,
    loadReport: {
      received: payload.loadReport.received,
      accepted: payload.loadReport.accepted,
      quarantined: payload.loadReport.quarantined,
      unmatchedJoinPct: payload.loadReport.unmatchedJoinPct,
    },
    spine,
    reconciliations,
    affordability,
    routing,
    briefs,
    signOffQueue,
    agents,
  };
}

/**
 * Phase 3 data for the page: the backend synthetic aggregate when the
 * default-off API is enabled and answers in shape, otherwise the
 * labelled fixture. The fallback is deliberate and visible
 * (`dataSource.origin`), never silent: while the flag is off the core
 * tabs must not present fixture figures as module output.
 */
export async function fetchBettyPhase3(): Promise<Phase3Data> {
  try {
    const payload = await apiClient.get<unknown>("/betty/phase3/core/synthetic");
    const envelope = parsePhase3Envelope(payload);
    return parsePhase3CoreData(envelope.data) ?? PHASE3_SYNTHETIC_FIXTURE;
  } catch {
    return PHASE3_SYNTHETIC_FIXTURE;
  }
}
