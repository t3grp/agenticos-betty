import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();

vi.mock("@/lib/api-client", () => ({
  apiClient: { get: (...args: unknown[]) => get(...args) },
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
      this.name = "ApiError";
    }
  },
}));

import { ApiError } from "@/lib/api-client";

import {
  PHASE3_SYNTHETIC_FIXTURE,
  fetchBettyPhase3,
  parsePhase3CoreData,
  phase3HeadroomFte,
  phase3ReskillBeforeBuyPct,
  phase3VariancePct,
  phase3WithinTolerance,
} from "./phase3";

/** The backend core aggregate, in the shape /core/synthetic computes. */
const CORE_DATA = {
  dataSource: {
    type: "synthetic",
    origin: "backend",
    label: "Synthetic backend payload — Phase 3 modules, default-off flag on",
  },
  generatedAt: "2027-01-10T00:00:00Z",
  loadId: "load_synthetic_001",
  loadReport: { received: 7, accepted: 3, quarantined: 4, unmatchedJoinPct: 28.57 },
  spine: [
    {
      source: "spine",
      extractDate: "2027-01-08",
      ownerRole: "TP&O mapping owner (synthetic)",
      spineLineId: "SPINE-1",
      account: "ACCT-SYN-1",
      rp: "SAP",
      skill: "SK-SYN-1",
      month: "2027-02",
      ambitionFte: 10,
      atpFte: 9,
      openRoles: 1,
      bookedFte: null,
      joinState: "matched",
    },
  ],
  reconciliations: [
    {
      source: "ap27",
      extractDate: "2027-01-08",
      ownerRole: "cg_lead_role",
      id: "ambitionToRp",
      rp: "rp_sap",
      month: "2027-02",
      leftFte: 22,
      rightFte: 18,
      unmatchedFte: 4,
      exceptions: 2,
    },
  ],
  affordability: [
    {
      source: "revenue",
      extractDate: "2027-01-08",
      ownerRole: "TSC Lead + Finance (synthetic)",
      rp: "RP-B",
      month: "2027-02",
      revenueGrowthPct: null,
      affordableFte: 0,
      ambitionFte: null,
      atpFte: null,
      placeholder: true,
    },
  ],
  routing: [
    {
      source: "scheduling",
      extractDate: "2027-01-08",
      ownerRole: "rp_lead_role",
      roleId: "role_4",
      account: "acct_gamma",
      rp: "rp_sap",
      skill: "skill_niche",
      channel: "unrouted",
      ageingDays: 120,
      rationale: "blocked",
    },
  ],
  briefs: [
    {
      audience: "rpLeads",
      state: "draft",
      placeholderAffordability: true,
      pendingSignOffs: 1,
      ruleSetVersion: "rules-v0.1",
    },
  ],
  signOffQueue: [
    {
      submissionId: "synthetic-atp-2027-01",
      rp: "RP-A",
      cycle: "2027-01",
      revision: 1,
      state: "inReview",
      totalAtpFte: 12,
      missingRoles: ["rpLead", "engineLead", "tscFinance"],
      snapshotHash: "a60956e1061e",
    },
  ],
  agents: [
    {
      agent: "orchestrator",
      state: "exceptions",
      lastRun: "2027-01-10T00:00:00Z",
      exceptions: 3,
      ownerRole: "TP&O mapping owner (synthetic)",
    },
  ],
};

const ENVELOPE = {
  synthetic: true,
  data_classification: "synthetic only - no client data",
  state: "draft",
  persisted: false,
  commits_nothing: true,
  source_modules: ["talent_spine_data_loading", "workshop_join_key"],
  data: CORE_DATA,
};

beforeEach(() => {
  get.mockReset();
});

describe("betty phase3 synthetic data", () => {
  it("reads the backend core aggregate when the synthetic API answers", async () => {
    get.mockResolvedValueOnce(ENVELOPE);
    const data = await fetchBettyPhase3();
    expect(get).toHaveBeenCalledWith("/betty/phase3/core/synthetic");
    expect(data.dataSource).toEqual({
      type: "synthetic",
      origin: "backend",
      label: "Synthetic backend payload — Phase 3 modules, default-off flag on",
    });
    expect(data.spine[0]?.account).toBe("ACCT-SYN-1");
    expect(data.spine[0]?.bookedFte).toBeNull();
    expect(data.affordability[0]?.placeholder).toBe(true);
    expect(data.signOffQueue[0]?.missingRoles).toEqual(["rpLead", "engineLead", "tscFinance"]);
  });

  it("falls back to the labelled fixture while the API is default-off", async () => {
    get.mockRejectedValueOnce(new ApiError(503, "disabled"));
    const data = await fetchBettyPhase3();
    expect(data).toBe(PHASE3_SYNTHETIC_FIXTURE);
    expect(data.dataSource.origin).toBe("fixture");
    expect(data.spine.length).toBeGreaterThan(0);
    // The three reconciliations from the spec, exactly once each.
    expect(data.reconciliations.map((row) => row.id).sort()).toEqual([
      "ambitionToRp",
      "capabilityToRp",
      "revenueToAtp",
    ]);
    expect(data.affordability.every((row) => row.placeholder)).toBe(true);
    expect(data.briefs).toHaveLength(6);
    expect(data.signOffQueue.length).toBeGreaterThan(0);
    expect(data.agents.length).toBeGreaterThan(0);
  });

  it("falls back rather than rendering an unlabelled or half-shaped payload", async () => {
    get.mockResolvedValueOnce({ ...ENVELOPE, synthetic: false });
    expect((await fetchBettyPhase3()).dataSource.origin).toBe("fixture");
    get.mockResolvedValueOnce({
      ...ENVELOPE,
      data: { ...CORE_DATA, spine: [{ account: "ACCT-SYN-1" }] },
    });
    expect((await fetchBettyPhase3()).dataSource.origin).toBe("fixture");
    expect(parsePhase3CoreData(null)).toBeNull();
    expect(parsePhase3CoreData({ ...CORE_DATA, dataSource: { type: "live" } })).toBeNull();
  });

  it("computes variance as (left - right) / |right| with a 1% tolerance", () => {
    expect(phase3VariancePct(101, 100)).toBeCloseTo(1);
    expect(phase3VariancePct(90, 100)).toBeCloseTo(-10);
    const breach = PHASE3_SYNTHETIC_FIXTURE.reconciliations.find(
      (row) => row.id === "revenueToAtp",
    );
    const within = PHASE3_SYNTHETIC_FIXTURE.reconciliations.find(
      (row) => row.id === "capabilityToRp",
    );
    if (!breach || !within) throw new Error("fixture reconciliations missing");
    expect(phase3WithinTolerance(breach)).toBe(false);
    expect(phase3WithinTolerance(within)).toBe(true);
  });

  it("shows affordability shortfall as negative headroom, null without ambition", () => {
    const sap = PHASE3_SYNTHETIC_FIXTURE.affordability.find((row) => row.rp === "SAP");
    if (!sap) throw new Error("fixture affordability line missing");
    expect(phase3HeadroomFte(sap)).toBe(-22);
    expect(phase3HeadroomFte({ ...sap, ambitionFte: null })).toBeNull();
  });

  it("counts reskill/internal before buy, excluding unrouted roles", () => {
    expect(phase3ReskillBeforeBuyPct(PHASE3_SYNTHETIC_FIXTURE.routing)).toBeCloseTo(66.7, 1);
    expect(phase3ReskillBeforeBuyPct([])).toBeNull();
  });
});
