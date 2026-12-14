import { describe, expect, it } from "vitest";

import { workforceStrategyRedirect, workforceStrategyTarget } from "./workforce-strategy";

describe("workforce-strategy redirects", () => {
  it("sends the summary tab to insights to be tested", () => {
    expect(workforceStrategyTarget("summary")).toBe("/apps/betty/insights-to-be-tested");
  });

  it("sends the early-insights tab to insights to be tested", () => {
    expect(workforceStrategyTarget("early-insights")).toBe("/apps/betty/insights-to-be-tested");
  });

  it("sends every other tab to account vision", () => {
    expect(workforceStrategyTarget("accounts")).toBe("/apps/betty/account-vision");
    expect(workforceStrategyTarget("")).toBe("/apps/betty/account-vision");
    expect(workforceStrategyTarget(undefined)).toBe("/apps/betty/account-vision");
  });

  it("reads the first value when the tab is repeated in the query", () => {
    expect(workforceStrategyTarget(["early-insights", "accounts"])).toBe(
      "/apps/betty/insights-to-be-tested",
    );
    expect(workforceStrategyTarget(["accounts", "summary"])).toBe("/apps/betty/account-vision");
  });

  it("carries the country and sector scope to the target", () => {
    expect(workforceStrategyRedirect({ tab: "summary", country: "TH", sector: "mnc" })).toBe(
      "/apps/betty/insights-to-be-tested?country=TH&sector=mnc",
    );
    expect(workforceStrategyRedirect({ tab: "accounts", country: "MY", sector: "big" })).toBe(
      "/apps/betty/account-vision?country=MY&sector=big",
    );
  });

  it("takes the default scope when none is given", () => {
    expect(workforceStrategyRedirect({})).toBe("/apps/betty/account-vision?country=SG&sector=all");
  });

  it("normalises the scope the way the Betty filters do", () => {
    expect(workforceStrategyRedirect({ tab: "summary", country: "th", sector: "hmps" })).toBe(
      "/apps/betty/insights-to-be-tested?country=TH&sector=hps",
    );
    expect(workforceStrategyRedirect({ country: ["ID", "SG"], sector: ["big"] })).toBe(
      "/apps/betty/account-vision?country=ID&sector=big",
    );
  });
});
