/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));

vi.mock("next/navigation", () => nav);
vi.mock("@/lib/betty-enforce", () => ({ enforceBetty: vi.fn(async () => null) }));
vi.mock("@/lib/betty/account-vision-held-copy", () => ({ loadHeldCopy: () => ({}) }));
vi.mock("@/lib/betty/account-vision-rows", () => ({ loadAccountVisionRows: () => [] }));
vi.mock("@/components/betty/betty-account-vision", () => ({ BettyAccountVision: () => null }));
vi.mock("@/components/betty/betty-architecture", () => ({ BettyArchitecture: () => null }));
vi.mock("@/components/betty/betty-insights-to-be-tested", () => ({
  BettyInsightsToBeTested: () => null,
}));
vi.mock("@/components/betty/betty-coming-soon", () => ({ BettyComingSoon: () => null }));
vi.mock("@/components/betty/betty-internal", () => ({ BettyInternal: () => null }));
vi.mock("@/components/betty/betty-readiness", () => ({ BettyReadiness: () => null }));
vi.mock("@/components/betty/betty-future-action", () => ({ BettyFutureAction: () => null }));
vi.mock("@/components/betty/betty-planning", () => ({ BettyPlanning: () => null }));
vi.mock("@/components/betty/betty-market", () => ({ BettyMarket: () => null }));
vi.mock("@/components/betty/betty-synthesis", () => ({ BettySynthesis: () => null }));

import BettyModulePage from "./page";

function open(module: string) {
  return BettyModulePage({
    params: Promise.resolve({ locale: "en" as const, module }),
    searchParams: Promise.resolve({}),
  });
}

describe("betty module page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("answers 404 for knowledge, which BettyOS hides", async () => {
    await expect(open("knowledge")).rejects.toThrow("not-found");
    expect(nav.notFound).toHaveBeenCalled();
  });

  it("renders a shown module without a 404", async () => {
    const out = await open("insights-to-be-tested");
    expect(out).toBeTruthy();
    expect(nav.notFound).not.toHaveBeenCalled();
  });
});
