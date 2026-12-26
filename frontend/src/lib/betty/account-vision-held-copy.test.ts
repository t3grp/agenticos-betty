import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
  BETTY_PRIVATE_MESSAGES_FILE: namesPath,
  BETTY_PRIVATE_SINGAPORE_ROWS_FILE: rowsPath,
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

  it("normalizes whitespace and deduplicates derived held names", () => {
    const normalizedCopyPath = join(fixtureDir, "held-copy-normalized.json");
    const normalizedRowsPath = join(fixtureDir, "singapore-rows-normalized.json");
    writeFileSync(
      normalizedCopyPath,
      JSON.stringify({ names: ["  Synthetic   Vendor ", "Synthetic Vendor"], copy: {} }),
    );
    writeFileSync(
      normalizedRowsPath,
      JSON.stringify({
        singapore: {
          demand: { accounts: [{ name: " Synthetic  Account, Synthetic Account " }] },
          positioning: {
            rivals: [
              {
                account: " Synthetic Rival ",
                advisory: "Synthetic Advisory (Lead),  Synthetic Advisory",
              },
            ],
          },
        },
      }),
    );

    expect(
      heldNames({
        BETTY_PRIVATE_MESSAGES_FILE: normalizedCopyPath,
        BETTY_PRIVATE_SINGAPORE_ROWS_FILE: normalizedRowsPath,
      }),
    ).toEqual([
      "Synthetic Account",
      "Synthetic Rival",
      "Synthetic Advisory",
      "Synthetic Vendor",
    ]);
  });

  it("reads keys and falls back to neutral copy", () => {
    const neutralCatalog = "Synthetic neutral catalog placeholder";
    const privateCopy = loadHeldCopy(PRIVATE_ENV);
    expect(heldKeys(PRIVATE_ENV)).toEqual(["syntheticKey"]);
    expect(heldOr(privateCopy, "syntheticKey", neutralCatalog)).toBe("Synthetic private copy");
    expect(heldOr(null, "syntheticKey", neutralCatalog)).toBe(neutralCatalog);
    expect(heldOr(privateCopy, "missingKey", neutralCatalog)).toBe(neutralCatalog);
  });

  it("renders replacement copy as plain text", () => {
    const privateText = "Synthetic <em>private</em> copy";
    const rendered = renderToStaticMarkup(
      createElement("p", null, heldOr({ syntheticKey: privateText }, "syntheticKey", "Neutral")),
    );
    expect(rendered).toBe("<p>Synthetic &lt;em&gt;private&lt;/em&gt; copy</p>");
  });

  it("matches whole words case-insensitively", () => {
    expect(wholeWord("Synthetic").test("A SYNTHETIC vendor")).toBe(true);
    expect(wholeWord("Synthetic").test("nonsynthetic")).toBe(false);
  });

  it("escapes punctuation and enforces letter and number boundaries", () => {
    const matcher = wholeWord("A+B?");
    expect(matcher.test("The A+B? option is synthetic")).toBe(true);
    expect(matcher.test("xA+B? option")).toBe(false);
    expect(matcher.test("A+B?2 option")).toBe(false);
    expect(wholeWord("C++").test("Use C++.")).toBe(true);
  });

  it("fails closed when the enabled copy source is not configured", () => {
    expect(loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "true" })).toBeNull();
  });
});
