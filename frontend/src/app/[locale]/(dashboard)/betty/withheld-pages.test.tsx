/**
 * @vitest-environment node
 */
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { BettyWithheld } from "@/components/betty/betty-withheld";

vi.mock("@/lib/betty-enforce", () => ({ enforceBetty: vi.fn(async () => null) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/betty/account-vision-held-copy", () => ({ loadHeldCopy: () => ({}) }));
vi.mock("@/lib/betty/account-vision-rows", () => ({ loadAccountVisionRows: () => null }));
vi.mock("@/components/betty/betty-account-vision", () => ({ BettyAccountVision: () => null }));
vi.mock("@/components/betty/betty-action", () => ({ BettyAction: () => null }));
vi.mock("@/components/betty/betty-architecture", () => ({ BettyArchitecture: () => null }));
vi.mock("@/components/betty/betty-automation", () => ({ BettyAutomation: () => null }));
vi.mock("@/components/betty/betty-coming-soon", () => ({ BettyComingSoon: () => null }));
vi.mock("@/components/betty/betty-executive", () => ({ BettyExecutive: () => null }));
vi.mock("@/components/betty/betty-future-action", () => ({ BettyFutureAction: () => null }));
vi.mock("@/components/betty/betty-insights-to-be-tested", () => ({
  BettyInsightsToBeTested: () => null,
}));
vi.mock("@/components/betty/betty-internal", () => ({ BettyInternal: () => null }));
vi.mock("@/components/betty/betty-jtbd", () => ({ BettyJtbd: () => null }));
vi.mock("@/components/betty/betty-landscape", () => ({ BettyLandscape: () => null }));
vi.mock("@/components/betty/betty-market", () => ({ BettyMarket: () => null }));
vi.mock("@/components/betty/betty-planning", () => ({ BettyPlanning: () => null }));
vi.mock("@/components/betty/betty-readiness", () => ({ BettyReadiness: () => null }));
vi.mock("@/components/betty/betty-synthesis", () => ({ BettySynthesis: () => null }));

import Action from "./action/page";
import Automation from "./automation/page";
import AiFirst from "./executive-ai-first/page";
import Insights from "./executive-insights/page";
import ExecutiveLandscape from "./executive-landscape/page";
import Maturity from "./executive-maturity/page";
import Jtbd from "./jtbd/page";
import Landscape from "./landscape/page";
import ModulePage from "./[module]/page";
import Executive from "./page";
import Readiness from "./readiness/page";
import Reskilling from "./reskilling/page";
import SkillsGap from "./skills-gap/page";

describe("withheld Betty pages", () => {
  it.each([
    ["exec", Executive],
    ["exec", AiFirst],
    ["exec", Insights],
    ["exec", Maturity],
    ["landscape", Landscape],
    ["landscape", ExecutiveLandscape],
    ["readiness", Readiness],
    ["skills-gap", SkillsGap],
    ["reskilling", Reskilling],
    ["automation", Automation],
    ["jtbd", Jtbd],
    ["action", Action],
  ])("sends only the withheld panel for %s", async (moduleId, Page) => {
    const view = (await Page()) as ReactElement<{ moduleId: string }>;
    expect(view.type).toBe(BettyWithheld);
    expect(view.props).toEqual({ moduleId });
  });

  it.each([
    "readiness",
    "skills-gap",
    "reskilling",
    "automation",
    "jtbd",
    "action",
    "internal",
    "insights-to-be-tested",
  ])("sends only the withheld panel for /betty/%s through the module route", async (module) => {
    const view = (await ModulePage({
      params: Promise.resolve({ locale: "en" as const, module }),
      searchParams: Promise.resolve({}),
    })) as ReactElement;
    expect(view.type).toBe(BettyWithheld);
    expect(view.props).toEqual({ moduleId: module });
  });
});
