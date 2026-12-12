import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  ACCOUNT_VISION_ROWS_ENV,
  heldKeys,
  heldNames,
  heldOr,
  loadHeldCopy,
  wholeWord,
} from "./account-vision-held-copy";

const fixtureDir = mkdtempSync(join(tmpdir(), "betty-private-fixture-"));
const namesPath = join(fixtureDir, "held-copy.json");
const rowsPath = join(fixtureDir, "singapore-rows.json");
writeFileSync(
  namesPath,
  JSON.stringify({ names: ["Synthetic Vendor"], copy: { syntheticKey: "Synthetic private copy" } }),
);
writeFileSync(
  rowsPath,
  JSON.stringify({
    singapore: {
      demand: { accounts: [{ name: "Synthetic Account" }] },
      positioning: {
        rivals: [
          {
            account: "Synthetic Rival",
            advisory: "Synthetic Advisory",
            localIt: "Synthetic Local IT",
            globalIt: "Synthetic Global IT",
            price: "Synthetic Price",
          },
        ],
      },
    },
  }),
);
const PRIVATE_ENV = {
  [ACCOUNT_VISION_ROWS_ENV]: "true",
  BETTY_HELD_NAMES_FILE: namesPath,
  BETTY_HELD_SINGAPORE_ROWS_FILE: rowsPath,
};

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

describe("private Betty copy runtime source", () => {
  it("does not read the private copy while the held-row flag is off", () => {
    expect(loadHeldCopy({ BETTY_ACCOUNT_VISION_ROWS: "false" })).toBeNull();
  });

  it("loads only the configured synthetic copy when enabled", () => {
    expect(loadHeldCopy(PRIVATE_ENV)).toEqual({ syntheticKey: "Synthetic private copy" });
  });

  it("derives held names from the runtime sources", () => {
    expect(heldNames(PRIVATE_ENV)).toEqual(
      expect.arrayContaining(["Synthetic Account", "Synthetic Rival", "Synthetic Vendor"]),
    );
  });

  it("reads keys and falls back to neutral copy", () => {
    expect(heldKeys(PRIVATE_ENV)).toEqual(["syntheticKey"]);
    expect(heldOr({ syntheticKey: "Synthetic private copy" }, "syntheticKey", "Neutral")).toBe(
      "Synthetic private copy",
    );
    expect(heldOr(null, "syntheticKey", "Neutral")).toBe("Neutral");
  });

  it("matches whole words case-insensitively", () => {
    expect(wholeWord("Synthetic").test("A SYNTHETIC vendor")).toBe(true);
    expect(wholeWord("Synthetic").test("nonsynthetic" )).toBe(false);
  });

  it("fails closed when the enabled copy source is not configured", () => {
    expect(() => loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "true" })).toThrow(
      "BETTY_HELD_NAMES_FILE is required",
    );
  });
});
