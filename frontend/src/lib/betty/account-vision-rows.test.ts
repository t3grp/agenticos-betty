import { describe, expect, it } from "vitest";

import {
  ACCOUNT_VISION_ROWS_ENV,
  aggregateSingapore,
  loadAccountVisionRows,
} from "./account-vision-rows";
import data from "./account-vision-singapore.rows.json";

const COPY_ORGS = [
  "ST Telemedia",
  "NTUC",
  "DBS",
  "NETS",
  "ASM",
  "Grab",
  "Power",
  "Accenture",
  "Palantir",
  "Snowflake",
  "Databricks",
  "Azure",
  "AWS",
  "Salesforce",
  "Pega",
  "ServiceNow",
  "Oracle",
  "Copilot",
  "Sunline",
  "Temus",
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every account and rival firm the rows name, split into single names. */
function heldNames(): string[] {
  const { demand, positioning } = data.singapore;
  const firms = positioning.rivals.flatMap((rival) => [
    rival.advisory,
    rival.localIt,
    rival.globalIt,
    rival.price,
  ]);
  const named = [
    ...demand.accounts.map((account) => account.name),
    ...positioning.rivals.map((rival) => rival.account),
    ...firms.flatMap((firm) => (firm ? firm.replace(/\s*\(.*?\)/g, "").split(/,\s*/) : [])),
  ];
  return [...new Set([...named, ...COPY_ORGS])];
}

function mentionsHeldName(text: string): string | undefined {
  return heldNames().find((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`).test(text));
}

describe("loadAccountVisionRows", () => {
  it("keeps the rows off unless the server flag is exactly true", () => {
    for (const env of [
      {},
      { [ACCOUNT_VISION_ROWS_ENV]: "1" },
      { [ACCOUNT_VISION_ROWS_ENV]: "TRUE" },
      { [ACCOUNT_VISION_ROWS_ENV]: "" },
    ]) {
      const result = loadAccountVisionRows(env);
      expect(result.enabled).toBe(false);
      expect(result.singapore.mode).toBe("aggregate");
    }
  });

  it("returns the named rows and the graduates source when the flag is true", () => {
    const result = loadAccountVisionRows({ [ACCOUNT_VISION_ROWS_ENV]: "true" });
    expect(result.enabled).toBe(true);
    if (result.singapore.mode !== "rows") throw new Error("expected the rows view");
    expect(result.singapore.rows.positioning.rivals).toHaveLength(14);
    expect(result.graduates).toEqual(data.graduates);
  });

  it("returns no account or firm name and no graduates copy when the flag is off", () => {
    const result = loadAccountVisionRows({});
    expect(mentionsHeldName(JSON.stringify(result))).toBeUndefined();
    expect(result.graduates).toBeNull();
  });

  it("masks counts under five as <5 and keeps the rest as numbers", () => {
    const counts = aggregateSingapore(data.singapore);
    expect(counts.tiers.map((row) => [row.tier, row.accounts])).toEqual([
      ["diamond", "<5"],
      ["portfolio", 5],
      ["foundation", 5],
      ["opportunistic", "<5"],
    ]);
    expect(counts.total).toEqual({
      accounts: 14,
      advisory: 10,
      localIt: 5,
      globalIt: 6,
      price: "<5",
    });
    expect(counts.demand).toEqual({ accounts: "<5", withAmbition: "<5" });
  });

  it("reads the process environment when it is called without an environment", () => {
    expect(typeof loadAccountVisionRows().enabled).toBe("boolean");
  });
});
