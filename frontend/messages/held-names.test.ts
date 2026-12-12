import messages from "./en.json";
import { describe, expect, it } from "vitest";

import { heldNames, wholeWord } from "@/lib/betty/account-vision-held-copy";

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

function leaves(node: unknown, prefix: string): Array<[string, string]> {
  if (typeof node === "string") return [[prefix, node]];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, child]) =>
    leaves(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("public Betty message placeholders", () => {
  it("keeps private copy out of the checked-in English catalog", () => {
    const values = strings(messages.betty);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => /^Private Betty copy \d{4}$/.test(value))).toBe(true);
  });
});
