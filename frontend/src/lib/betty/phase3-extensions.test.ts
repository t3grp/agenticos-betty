import { describe, expect, it, vi } from "vitest";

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
  fetchBettyPhase3Extension,
  fetchBettyPhase3Status,
  normalizePhase3ExtensionData,
  parsePhase3Envelope,
  PHASE3_EXTENSION_FEATURES,
  phase3ExtensionByTab,
  Phase3UnavailableError,
} from "./phase3-extensions";

const ENVELOPE = {
  synthetic: true,
  data_classification: "synthetic only - no client data",
  state: "draft",
  persisted: false,
  commits_nothing: true,
  source_modules: ["security_review"],
  data: { enabled: true },
};

describe("betty phase3 extension registry", () => {
  it("covers the twelve remaining features exactly once, UAT last", () => {
    expect(PHASE3_EXTENSION_FEATURES).toHaveLength(12);
    expect(new Set(PHASE3_EXTENSION_FEATURES.map((feature) => feature.id)).size).toBe(12);
    expect(new Set(PHASE3_EXTENSION_FEATURES.map((feature) => feature.tab)).size).toBe(12);
    expect(new Set(PHASE3_EXTENSION_FEATURES.map((feature) => feature.endpoint)).size).toBe(12);
    expect(PHASE3_EXTENSION_FEATURES.at(-1)?.id).toBe("productionUat");
    for (const feature of PHASE3_EXTENSION_FEATURES) {
      expect(feature.endpoint).toMatch(/^\/betty\/phase3\/[a-z0-9-]+\/synthetic$/);
      expect(phase3ExtensionByTab(feature.tab)?.id).toBe(feature.id);
    }
  });
});

describe("phase3 envelope parsing", () => {
  it("accepts the labelled synthetic envelope", () => {
    expect(parsePhase3Envelope(ENVELOPE).source_modules).toEqual(["security_review"]);
  });

  it("refuses unlabelled or committing payloads instead of rendering them", () => {
    for (const bad of [
      null,
      {},
      { ...ENVELOPE, synthetic: false },
      { ...ENVELOPE, persisted: true },
      { ...ENVELOPE, commits_nothing: false },
      { ...ENVELOPE, state: "issued" },
    ]) {
      expect(() => parsePhase3Envelope(bad)).toThrow(Phase3UnavailableError);
    }
  });
});

describe("phase3 extension fetching", () => {
  it("reads status and feature summaries through the proxy paths", async () => {
    get.mockResolvedValueOnce({
      ...ENVELOPE,
      data: { enabled: false, enable_env: "BETTY_PHASE3_SYNTHETIC_ENABLED", modules: {} },
    });
    const status = await fetchBettyPhase3Status();
    expect(get).toHaveBeenCalledWith("/betty/phase3/status");
    expect(status.data.enabled).toBe(false);

    get.mockResolvedValueOnce(ENVELOPE);
    await fetchBettyPhase3Extension("securityReview");
    expect(get).toHaveBeenCalledWith("/betty/phase3/security-review/synthetic");
  });

  it("maps default-off, not-wired and forbidden refusals to unavailable reasons", async () => {
    for (const [status, reason] of [
      [503, "disabled"],
      [404, "notWired"],
      [403, "forbidden"],
      [500, "error"],
    ] as const) {
      get.mockRejectedValueOnce(new ApiError(status, "refused"));
      await expect(fetchBettyPhase3Extension("deploymentAws")).rejects.toMatchObject({ reason });
    }
  });
});

describe("phase3 extension normalisation", () => {
  it("prefers summary/checks/provenance and keeps provenance separate", () => {
    const view = normalizePhase3ExtensionData({
      summary: { gate: "blocked", findings: 3 },
      checks: [{ id: "SEC-01", state: "pass", owner_role: "security_lead_role" }],
      provenance: { source: "synthetic", extract_date: "2027-01-08" },
    });
    expect(view.summary).toEqual([
      { key: "gate", value: "blocked" },
      { key: "findings", value: "3" },
    ]);
    expect(view.tables[0]?.name).toBe("checks");
    expect(view.tables[0]?.rows).toEqual([["SEC-01", "pass", "security_lead_role"]]);
    expect(view.provenance).toContainEqual({ key: "extract_date", value: "2027-01-08" });
  });

  it("renders module-shaped self-check dicts and never echoes secret strings", () => {
    const view = normalizePhase3ExtensionData({
      clean: { findings: 0, secrets_refused: 2 },
      planted: { findings: 4, api_token: "should-not-render" },
      gaps: ["iam_checklist: rotation"],
      owner_role: "planning_lead_role",
    });
    const rendered = JSON.stringify(view);
    expect(rendered).not.toContain("should-not-render");
    expect(view.summary).toContainEqual({ key: "clean.secrets_refused", value: "2" });
    expect(view.lists[0]).toMatchObject({ name: "gaps" });
    expect(view.provenance).toContainEqual({ key: "owner_role", value: "planning_lead_role" });
  });

  it("bounds rows and columns", () => {
    const rows = Array.from({ length: 60 }, (_, index) => ({
      a: index,
      b: 1,
      c: 1,
      d: 1,
      e: 1,
      f: 1,
      g: 1,
      h: 1,
      i: 1,
    }));
    const view = normalizePhase3ExtensionData({ items: rows });
    expect(view.tables[0]?.rows).toHaveLength(50);
    expect(view.tables[0]?.columns).toHaveLength(8);
    expect(view.tables[0]?.truncated).toBe(true);
  });
});
