import { describe, expect, it } from "vitest";

import { workforceStrategyTarget } from "./workforce-strategy";

describe("workforce-strategy redirects", () => {
  it("sends the summary tab to insights to be tested", () => {
    expect(workforceStrategyTarget("summary")).toBe("/betty/insights-to-be-tested");
  });

  it("sends the early-insights tab to insights to be tested", () => {
    expect(workforceStrategyTarget("early-insights")).toBe("/betty/insights-to-be-tested");
  });

  it("sends every other tab to account vision", () => {
    expect(workforceStrategyTarget("accounts")).toBe("/betty/account-vision");
    expect(workforceStrategyTarget("")).toBe("/betty/account-vision");
    expect(workforceStrategyTarget(undefined)).toBe("/betty/account-vision");
  });

  it("reads the first value when the tab is repeated in the query", () => {
    expect(workforceStrategyTarget(["early-insights", "accounts"])).toBe(
      "/betty/insights-to-be-tested",
    );
    expect(workforceStrategyTarget(["accounts", "summary"])).toBe("/betty/account-vision");
  });
});
