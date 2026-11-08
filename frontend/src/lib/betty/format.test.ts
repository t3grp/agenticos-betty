import { describe, expect, it } from "vitest";

import { formatBettyTimestamp } from "./format";

describe("formatBettyTimestamp", () => {
  it("formats a valid instant in Singapore time", () => {
    // 2026-11-08T01:30Z is 09:30 in Singapore (UTC+8).
    expect(formatBettyTimestamp("en", "2026-11-08T01:30:00Z")).toBe("Nov 8, 2026, 9:30 AM");
  });

  it("returns the raw text when the value is not a date", () => {
    expect(formatBettyTimestamp("en", "not-a-date")).toBe("not-a-date");
  });

  it("returns the raw text when Intl rejects the locale", () => {
    expect(formatBettyTimestamp("not a locale!", "2026-11-08T01:30:00Z")).toBe(
      "2026-11-08T01:30:00Z",
    );
  });
});
