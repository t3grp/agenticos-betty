import { describe, expect, it } from "vitest";

import en from "./en.json";

/**
 * A repository path is a note for a developer, not copy for a person. It
 * reached the Market view once (a "see betty-docs/..." pointer in the DDSS-SEA
 * note), and nothing flagged it: the i18n guard asks whether text is in the
 * catalog, not what the text says.
 */
const REPO_PATH =
  /betty-docs\/|port-notes|\b[\w-]+(?:\/[\w.-]+)+\.(?:md|ts|tsx|py|ya?ml|json|sql)\b/i;

function strings(node: unknown, trail: string[] = []): { key: string; text: string }[] {
  if (typeof node === "string") return [{ key: trail.join("."), text: node }];
  if (node && typeof node === "object")
    return Object.entries(node).flatMap(([key, value]) => strings(value, [...trail, key]));
  return [];
}

describe("Betty catalog copy", () => {
  const copy = strings(en.betty, ["betty"]);

  it("reads the whole namespace", () => {
    expect(copy.length).toBeGreaterThan(200);
    expect(copy.map((entry) => entry.key)).toContain("betty.market.ddssDeviation");
  });

  it("names no repository path in any visible string", () => {
    const offenders = copy.filter((entry) => REPO_PATH.test(entry.text)).map((entry) => entry.key);

    expect(offenders).toEqual([]);
  });

  it("notices a repository path when one is written", () => {
    expect(REPO_PATH.test("see betty-docs/port-notes-c.md")).toBe(true);
    expect(REPO_PATH.test("see docs/howto/translate.md")).toBe(true);
    expect(REPO_PATH.test("Individual demand roles are excluded.")).toBe(false);
  });

  it("explains the DDSS-SEA routing note in plain words", () => {
    expect(en.betty.market.ddssDeviation).toBe(
      "In Betty Next, DDSS-SEA is a static page, not a module. BettyOS serves it as a module.",
    );
  });
});
