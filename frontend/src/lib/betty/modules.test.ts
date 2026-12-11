import { describe, expect, it } from "vitest";
import { pageHasSteps, stepsForPage } from "@/lib/onboarding/tour";
import { Perm } from "@/types/permissions";

import {
  BETTY_APP_ROUTES,
  BETTY_BUILT_MODULES,
  BETTY_HIDDEN_MODULES,
  BETTY_MODULE_IDS,
  bettyModuleForPath,
  bettyModulePath,
  isBettyModuleId,
} from "./modules";

describe("betty modules", () => {
  it("lists all twenty-four module ids", () => {
    expect(BETTY_MODULE_IDS).toHaveLength(24);
    expect(new Set(BETTY_MODULE_IDS).size).toBe(24);
  });

  it("serves the data-flow module at its static /betty/data-flow page", () => {
    expect(BETTY_BUILT_MODULES.has("data-flow")).toBe(true);
    expect(bettyModulePath("data-flow")).toBe("/betty/data-flow");
    expect(bettyModuleForPath("/betty/data-flow")).toBe("data-flow");
  });

  it("serves the Executive module at /betty and the rest under /betty/<id>", () => {
    expect(bettyModulePath("exec")).toBe("/betty");
    expect(bettyModulePath("skills-gap")).toBe("/betty/skills-gap");
  });

  it("serves Jobs to be Done at its native Betty route", () => {
    expect(bettyModulePath("jtbd")).toBe("/betty/jtbd");
  });

  it("serves Jobs Research at its native Betty route", () => {
    expect(BETTY_BUILT_MODULES.has("jobs-research")).toBe(true);
    expect(bettyModulePath("jobs-research")).toBe("/betty/jobs-research");
  });

  it("adds the dashboard modules as ids served under /betty/<id>", () => {
    expect(BETTY_MODULE_IDS).toContain("account-vision");
    expect(BETTY_MODULE_IDS).toContain("insights-to-be-tested");
    expect(BETTY_BUILT_MODULES.has("account-vision")).toBe(true);
    expect(BETTY_BUILT_MODULES.has("insights-to-be-tested")).toBe(true);
    expect(bettyModulePath("account-vision")).toBe("/betty/account-vision");
    expect(bettyModulePath("insights-to-be-tested")).toBe("/betty/insights-to-be-tested");
  });

  it("maps settings to its app route outside /betty and keeps chat on /betty/chat", () => {
    expect(bettyModulePath("chat")).toBe("/betty/chat");
    expect(bettyModuleForPath("/betty/chat")).toBe("chat");
    expect(bettyModulePath("settings")).toBe("/betty/settings");
    expect(BETTY_APP_ROUTES).toEqual({});
  });

  it("hides knowledge from BettyOS, so its address is a 404", () => {
    expect(BETTY_HIDDEN_MODULES.has("knowledge")).toBe(true);
    expect(BETTY_HIDDEN_MODULES.has("settings")).toBe(false);
  });

  it("marks the twenty-one implemented modules as built", () => {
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
  it("resolves each module's own path to its id, the Executive at /betty included", () => {
    for (const id of BETTY_MODULE_IDS) {
      expect(bettyModuleForPath(bettyModulePath(id))).toBe(id);
    }
    expect(bettyModuleForPath("/betty")).toBe("exec");
  });

  it("returns null for Betty pages that are not modules", () => {
    expect(bettyModuleForPath("/betty/help")).toBeNull();
    expect(bettyModuleForPath("/betty/whats-new")).toBeNull();
    expect(bettyModuleForPath("/betty/monthly-perspective")).toBeNull();
  });

  it("accepts known ids and rejects anything else", () => {
    expect(isBettyModuleId("chat")).toBe(true);
    expect(isBettyModuleId("nope")).toBe(false);
  });
});
