import messages from "./en.json";
import { describe, expect, it } from "vitest";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("public Betty message placeholders", () => {
  it("keeps private copy out of the checked-in English catalog", () => {
    const values = strings(messages.betty);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => /^Private Betty copy \d{4}$/.test(value))).toBe(true);
  });
});
