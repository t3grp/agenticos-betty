import { describe, expect, it } from "vitest";

import { BETTY_BUILT_MODULES, BETTY_MODULE_IDS, bettyModulePath, isBettyModuleId } from "./modules";

describe("betty modules", () => {
  it("lists all twenty-one modules from betty-next's route table", () => {
    expect(BETTY_MODULE_IDS).toHaveLength(21);
    expect(new Set(BETTY_MODULE_IDS).size).toBe(21);
  });

  it("serves the Executive module at /betty and the rest under /betty/<id>", () => {
    expect(bettyModulePath("exec")).toBe("/betty");
    expect(bettyModulePath("skills-gap")).toBe("/betty/skills-gap");
  });

  it("marks the seven implemented modules as built", () => {
    expect([...BETTY_BUILT_MODULES]).toEqual([
      "exec",
      "landscape",
      "readiness",
      "skills-gap",
      "reskilling",
      "market",
      "ddss-sea",
    ]);
  });

  it("accepts known ids and rejects anything else", () => {
    expect(isBettyModuleId("chat")).toBe(true);
    expect(isBettyModuleId("nope")).toBe(false);
  });
});
