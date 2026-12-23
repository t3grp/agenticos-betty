import { describe, expect, it } from "vitest";
import { pageHasSteps, stepsForPage } from "@/lib/onboarding/tour";
import { Perm } from "@/types/permissions";

import {
  BETTY_APP_ROUTES,
  BETTY_BUILT_MODULES,
  BETTY_HIDDEN_MODULES,
  BETTY_MODULE_IDS,
  BETTY_SEARCH_MODULES,
  BETTY_APP_ID,
  BETTY_APP_PATH,
  bettyLegacyModulePath,
  bettyModuleForPath,
  bettyModulePath,
  bettyNavigationModule,
  isBettyPath,
  isBettyModuleId,
} from "./modules";

describe("betty modules", () => {
  it("lists all twenty-five module ids", () => {
    expect(BETTY_MODULE_IDS).toHaveLength(25);
    expect(new Set(BETTY_MODULE_IDS).size).toBe(25);
  });

  it("serves the data-flow module at its static /apps/betty/data-flow page", () => {
    expect(BETTY_BUILT_MODULES.has("data-flow")).toBe(true);
    expect(bettyModulePath("data-flow")).toBe("/apps/betty/data-flow");
    expect(bettyModuleForPath("/apps/betty/data-flow")).toBe("data-flow");
    expect(bettyModuleForPath("/betty/data-flow")).toBe("data-flow");
  });

  it("serves the Executive module at /apps/betty and the rest under /apps/betty/<id>", () => {
    expect(BETTY_APP_ID).toBe("betty");
    expect(BETTY_APP_PATH).toBe("/apps/betty");
    expect(bettyModulePath("exec")).toBe("/apps/betty");
    expect(bettyLegacyModulePath("exec")).toBe("/betty");
    expect(bettyModulePath("skills-gap")).toBe("/apps/betty/skills-gap");
    expect(bettyLegacyModulePath("skills-gap")).toBe("/betty/skills-gap");
  });

  it("serves Jobs to be Done at its native Betty route", () => {
    expect(bettyModulePath("jtbd")).toBe("/apps/betty/jtbd");
  });

  it("serves Jobs Research at its native Betty route", () => {
    expect(BETTY_BUILT_MODULES.has("jobs-research")).toBe(true);
    expect(bettyModulePath("jobs-research")).toBe("/apps/betty/jobs-research");
  });

  it("adds the dashboard modules as ids served under /apps/betty/<id>", () => {
    expect(BETTY_MODULE_IDS).toContain("account-vision");
    expect(BETTY_MODULE_IDS).toContain("insights-to-be-tested");
    expect(BETTY_BUILT_MODULES.has("account-vision")).toBe(true);
    expect(BETTY_BUILT_MODULES.has("insights-to-be-tested")).toBe(true);
    expect(bettyModulePath("account-vision")).toBe("/apps/betty/account-vision");
    expect(bettyModulePath("insights-to-be-tested")).toBe("/apps/betty/insights-to-be-tested");
  });

  it("keeps chat and settings inside the Betty app", () => {
    expect(bettyModulePath("chat")).toBe("/apps/betty/chat");
    expect(bettyModuleForPath("/betty/chat")).toBe("chat");
    expect(bettyModulePath("settings")).toBe("/apps/betty/settings");
    expect(BETTY_APP_ROUTES).toEqual({});
  });

  it("lights the parent rail row for the views betty-next opens inside it", () => {
    expect(bettyNavigationModule("skills-gap")).toBe("readiness");
    expect(bettyNavigationModule("reskilling")).toBe("readiness");
    expect(bettyNavigationModule("pipeline")).toBe("market");
    expect(bettyNavigationModule("clients")).toBe("market");
    expect(bettyNavigationModule("landscape")).toBe("landscape");
  });

  it("resolves the four executive addresses to the module they show, at both bases", () => {
    for (const base of ["/apps/betty", "/betty"]) {
      expect(bettyModuleForPath(`${base}/executive-landscape`)).toBe("landscape");
      expect(bettyModuleForPath(`${base}/executive-insights`)).toBe("exec");
      expect(bettyModuleForPath(`${base}/executive-maturity`)).toBe("exec");
      expect(bettyModuleForPath(`${base}/executive-ai-first`)).toBe("exec");
    }
    expect(bettyModuleForPath("/apps/betty/constructor")).toBeNull();
  });

  it("offers every built module without a rail row in quick search", () => {
    for (const { module } of BETTY_SEARCH_MODULES)
      expect(BETTY_BUILT_MODULES.has(module)).toBe(true);
    expect(BETTY_SEARCH_MODULES.map(({ module }) => module)).toEqual(
      expect.arrayContaining(["action", "ddss-sea", "synthesis", "internal", "data-flow"]),
    );
  });

  it("hides knowledge from BettyOS, so its address is a 404", () => {
    expect(BETTY_HIDDEN_MODULES.has("knowledge")).toBe(true);
    expect(BETTY_HIDDEN_MODULES.has("settings")).toBe(false);
  });

  it("marks the twenty-two implemented modules as built", () => {
    expect([...BETTY_BUILT_MODULES]).toEqual([
      "exec",
      "landscape",
      "readiness",
      "skills-gap",
      "reskilling",
      "market",
      "ddss-sea",
      "pipeline",
      "clients",
      "automation",
      "scenario",
      "jtbd",
      "into-the-future",
      "account-vision",
      "insights-to-be-tested",
      "action",
      "synthesis",
      "internal",
      "architecture",
      "data-flow",
      "jobs-research",
      "phase3",
    ]);
  });

  it.each([
    "pipeline",
    "clients",
    "automation",
    "scenario",
    "jtbd",
    "synthesis",
    "internal",
    "jobs-research",
  ] as const)("registers scoped help for %s", (id) => {
    const path = `/betty/${id}`;
    expect(pageHasSteps(path)).toBe(true);
    expect(
      stepsForPage(path, (permission) => permission === Perm.tablesView).map((step) => step.id),
    ).toEqual([`betty-${id}`]);
    expect(stepsForPage(path, () => false)).toEqual([]);
  });
  it("resolves each module's own path to its id, at both addresses", () => {
    for (const id of BETTY_MODULE_IDS) {
      expect(bettyModuleForPath(bettyModulePath(id))).toBe(id);
      expect(bettyModuleForPath(bettyLegacyModulePath(id))).toBe(id);
    }
    expect(bettyModuleForPath("/apps/betty")).toBe("exec");
    expect(bettyModuleForPath("/betty")).toBe("exec");
  });

  it("recognises both Betty addresses and nothing beside them", () => {
    expect(isBettyPath("/apps/betty")).toBe(true);
    expect(isBettyPath("/apps/betty/chat")).toBe(true);
    expect(isBettyPath("/betty")).toBe(true);
    expect(isBettyPath("/betty/chat")).toBe(true);
    expect(isBettyPath("/apps")).toBe(false);
    expect(isBettyPath("/apps/bettyish")).toBe(false);
    expect(isBettyPath("/bettyish")).toBe(false);
  });

  it("returns null for Betty pages that are not modules", () => {
    expect(bettyModuleForPath("/betty/help")).toBeNull();
    expect(bettyModuleForPath("/betty/whats-new")).toBeNull();
    expect(bettyModuleForPath("/betty/monthly-perspective")).toBeNull();
    expect(bettyModuleForPath("/apps/betty/help")).toBeNull();
  });

  it("accepts known ids and rejects anything else", () => {
    expect(isBettyModuleId("chat")).toBe(true);
    expect(isBettyModuleId("nope")).toBe(false);
  });
});
