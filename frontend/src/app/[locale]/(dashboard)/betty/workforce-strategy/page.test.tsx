/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { enforceBetty } from "@/lib/betty-enforce";

const nav = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));

vi.mock("next/navigation", () => nav);
vi.mock("@/lib/betty-enforce", () => ({ enforceBetty: vi.fn(async () => null) }));

import BettyWorkforceStrategyPage from "./page";

function open(locale: string, search: Record<string, string | string[]>) {
  return BettyWorkforceStrategyPage({
    params: Promise.resolve({ locale: locale as "en" }),
    searchParams: Promise.resolve(search),
  });
}

describe("workforce-strategy page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(enforceBetty).mockResolvedValue(null);
  });

  it("forwards the summary tab on the default locale with its scope", async () => {
    await expect(open("en", { tab: "summary", country: "TH", sector: "mnc" })).rejects.toThrow(
      "redirect:/apps/betty/insights-to-be-tested?country=TH&sector=mnc",
    );
  });

  it("keeps the locale prefix and the scope for another locale", async () => {
    await expect(open("de", { tab: "accounts", country: "MY", sector: "big" })).rejects.toThrow(
      "redirect:/de/apps/betty/account-vision?country=MY&sector=big",
    );
  });

  it("takes the default scope when the query carries none", async () => {
    await expect(open("en", {})).rejects.toThrow(
      "redirect:/apps/betty/account-vision?country=SG&sector=all",
    );
  });

  it("returns the Betty gate instead of redirecting", async () => {
    vi.mocked(enforceBetty).mockResolvedValueOnce("gated" as never);
    await expect(open("en", { tab: "summary" })).resolves.toBe("gated");
    expect(nav.redirect).not.toHaveBeenCalled();
  });
});
