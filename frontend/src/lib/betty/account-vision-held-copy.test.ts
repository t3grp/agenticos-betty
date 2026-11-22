import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import { ACCOUNT_VISION_ROWS_ENV } from "./account-vision-rows";
import { heldKeys, heldNames, heldOr, loadHeldCopy, wholeWord } from "./account-vision-held-copy";

const ON = { [ACCOUNT_VISION_ROWS_ENV]: "true" };

function catalogValue(key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
}

describe("loadHeldCopy", () => {
  it("returns the sentences only when the flag is exactly true", () => {
    expect(loadHeldCopy({})).toBeNull();
    expect(loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "false" })).toBeNull();
    expect(loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "1" })).toBeNull();
    expect(loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "TRUE" })).toBeNull();
    expect(loadHeldCopy(ON)).not.toBeNull();
  });

  it("reads process.env on every call", () => {
    const before = process.env[ACCOUNT_VISION_ROWS_ENV];
    try {
      delete process.env[ACCOUNT_VISION_ROWS_ENV];
      expect(loadHeldCopy()).toBeNull();
      process.env[ACCOUNT_VISION_ROWS_ENV] = "true";
      expect(loadHeldCopy()).not.toBeNull();
    } finally {
      if (before === undefined) delete process.env[ACCOUNT_VISION_ROWS_ENV];
      else process.env[ACCOUNT_VISION_ROWS_ENV] = before;
    }
  });
});

describe("held copy data", () => {
  it("holds a neutral sentence in the catalog for every held key", () => {
    for (const key of heldKeys()) {
      expect(typeof catalogValue(key), key).toBe("string");
    }
  });

  it("keeps the catalog sentence free of every held name", () => {
    for (const key of heldKeys()) {
      for (const name of heldNames()) {
        expect(catalogValue(key) as string, key).not.toMatch(wholeWord(name));
      }
    }
  });

  it("writes every held sentence as plain text", () => {
    const copy = loadHeldCopy(ON) ?? {};
    for (const [key, text] of Object.entries(copy)) {
      expect(text, key).not.toMatch(/[<>{}]|''/);
    }
  });

  it("differs from the catalog sentence for every held key", () => {
    const copy = loadHeldCopy(ON) ?? {};
    for (const key of heldKeys()) expect(copy[key], key).not.toBe(catalogValue(key));
  });
});

describe("heldOr", () => {
  it("answers with the held sentence when there is one and the neutral one otherwise", () => {
    expect(heldOr({ k: "real" }, "k", "neutral")).toBe("real");
    expect(heldOr({ k: "real" }, "other", "neutral")).toBe("neutral");
    expect(heldOr(null, "k", "neutral")).toBe("neutral");
  });
});

describe("heldNames", () => {
  it("lists accounts, rival firms, advisory and IT organisations without duplicates", () => {
    const names = heldNames();
    expect(names.length).toBeGreaterThan(10);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => name.trim() === name && name.length > 0)).toBe(true);
  });
});

describe("wholeWord", () => {
  it("matches a whole word in any case and not a fragment of a longer word", () => {
    const re = wholeWord("Abc");
    expect(re.test("the abc firm")).toBe(true);
    expect(re.test("ABC.")).toBe(true);
    expect(re.test("abcd")).toBe(false);
    expect(re.test("xabc")).toBe(false);
  });

  it("escapes regular expression characters in a name", () => {
    expect(wholeWord("A.B").test("a-b")).toBe(false);
    expect(wholeWord("A.B").test("a.b")).toBe(true);
  });
});
