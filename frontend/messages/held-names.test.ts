import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { heldNames, wholeWord } from "@/lib/betty/account-vision-held-copy";
import { SYNTHETIC_PRIVATE_COPY_ENV } from "../src/components/betty/fixtures/private-copy.synthetic";

/**
 * Message paths where a held name is a false positive: the word is a common word or a tool
 * name in that sentence, not the organisation. One entry per path, with the reason, and nothing
 * else exempts a bundle from this scan.
 */
const ALLOWED_AMBIGUOUS: ReadonlyArray<{ path: string; name: string; reason: string }> = [
  {
    path: "pages.channels.botTokenHintMatrix",
    name: "MAS",
    reason:
      "Tool name, not the organisation: the sentence says the homeserver runs MAS, which is Matrix Authentication Service (mas-cli).",
  },
];

const DIR = __dirname;
const BUNDLES = readdirSync(DIR).filter((file) => file.endsWith(".json"));
const REAL_PRIVATE_ENV = {
  BETTY_PRIVATE_MESSAGES_FILE: process.env.BETTY_PRIVATE_MESSAGES_FILE,
  BETTY_PRIVATE_SINGAPORE_ROWS_FILE: process.env.BETTY_PRIVATE_SINGAPORE_ROWS_FILE,
};
const HAS_BOTH_REAL_PRIVATE_MOUNTS = Boolean(
  REAL_PRIVATE_ENV.BETTY_PRIVATE_MESSAGES_FILE &&
    REAL_PRIVATE_ENV.BETTY_PRIVATE_SINGAPORE_ROWS_FILE,
);

function leaves(node: unknown, prefix: string): Array<[string, string]> {
  if (typeof node === "string") return [[prefix, node]];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, child]) =>
    leaves(child, prefix ? `${prefix}.${key}` : key),
  );
}

function hits(bundle: string, names: string[]): string[] {
  const tree: unknown = JSON.parse(readFileSync(path.join(DIR, bundle), "utf8"));
  const out: string[] = [];
  const matchers = names.map((name) => ({ name, re: wholeWord(name) }));
  for (const [key, value] of leaves(tree, "")) {
    for (const { name, re } of matchers) {
      const allowed = ALLOWED_AMBIGUOUS.some((a) => a.path === key && a.name === name);
      if (!allowed && re.test(value)) out.push(`${bundle}: ${key}`);
    }
  }
  return out;
}

describe("message bundles", () => {
  it("find every bundle", () => {
    expect(BUNDLES).toContain("en.json");
  });

  it.each(BUNDLES)("%s holds no held name as a whole word", (bundle) => {
    // The failure lists key paths only, so a hit never prints the name it found.
    expect(hits(bundle, heldNames(SYNTHETIC_PRIVATE_COPY_ENV))).toEqual([]);
  });

  it("does not accept a partial real private-mount configuration", () => {
    const hasMessageMount = Boolean(REAL_PRIVATE_ENV.BETTY_PRIVATE_MESSAGES_FILE);
    const hasRowsMount = Boolean(REAL_PRIVATE_ENV.BETTY_PRIVATE_SINGAPORE_ROWS_FILE);
    expect(hasMessageMount).toBe(hasRowsMount);
  });

  it.skipIf(!HAS_BOTH_REAL_PRIVATE_MOUNTS)("scans bundles against real held names when both private mounts exist", () => {
    const names = heldNames(REAL_PRIVATE_ENV);
    for (const bundle of BUNDLES) {
      // Report only bundle/key paths if a private name appears in public copy.
      expect(hits(bundle, names), bundle).toEqual([]);
    }
  });

  it("allows only entries that still match, so the list cannot go stale", () => {
    for (const entry of ALLOWED_AMBIGUOUS) {
      const tree: unknown = JSON.parse(readFileSync(path.join(DIR, "en.json"), "utf8"));
      const value = leaves(tree, "").find(([key]) => key === entry.path)?.[1] ?? "";
      expect(wholeWord(entry.name).test(value), entry.path).toBe(true);
    }
  });
});
