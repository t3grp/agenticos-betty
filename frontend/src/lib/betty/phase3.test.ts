import { describe, expect, it } from "vitest";

import {
  PHASE3_SYNTHETIC_FIXTURE,
  fetchBettyPhase3,
  phase3HeadroomFte,
  phase3ReskillBeforeBuyPct,
  phase3VariancePct,
  phase3WithinTolerance,
} from "./phase3";

describe("betty phase3 synthetic data", () => {
  it("is labelled synthetic and carries all seven views", async () => {
    const data = await fetchBettyPhase3();
    expect(data.dataSource.type).toBe("synthetic");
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

  it("shows affordability shortfall as negative headroom", () => {
    const sap = PHASE3_SYNTHETIC_FIXTURE.affordability.find((row) => row.rp === "SAP");
    if (!sap) throw new Error("fixture affordability line missing");
    expect(phase3HeadroomFte(sap)).toBe(-22);
  });

  it("counts reskill/internal before buy, excluding unrouted roles", () => {
    expect(phase3ReskillBeforeBuyPct(PHASE3_SYNTHETIC_FIXTURE.routing)).toBeCloseTo(66.7, 1);
    expect(phase3ReskillBeforeBuyPct([])).toBeNull();
  });
});
