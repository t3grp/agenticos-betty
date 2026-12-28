import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  ACCOUNT_VISION_ROWS_ENV,
  aggregateSingapore,
  loadAccountVisionRows,
} from "./account-vision-rows";
import data from "../../components/betty/fixtures/account-vision-rows.synthetic.json";
import { SYNTHETIC_PRIVATE_COPY_ENV } from "../../components/betty/fixtures/private-copy.synthetic";
const TEST_ROWS_ENV = SYNTHETIC_PRIVATE_COPY_ENV;
const malformedDir = mkdtempSync(join(tmpdir(), "betty-private-rows-"));
const malformedPath = join(malformedDir, "malformed.json");
const optionalRowsPath = join(malformedDir, "optional-cells.json");
writeFileSync(malformedPath, "{malformed synthetic fixture", "utf8");

afterAll(() => rmSync(malformedDir, { recursive: true, force: true }));

function loadRows(env: Record<string, string | undefined> = process.env) {
  return loadAccountVisionRows({ ...TEST_ROWS_ENV, ...env });
}

const OPTIONAL_CELL_FIELDS = ["ambition", "advisory", "localIt", "globalIt", "price"] as const;
type OptionalCellField = (typeof OPTIONAL_CELL_FIELDS)[number];
type SingaporeRowsFixture = {
  demand: { accounts: unknown[] };
  positioning: { rivals: unknown[] };
};
type RowsFixture = {
  singapore: SingaporeRowsFixture;
};

function cloneRowsFixture(): RowsFixture {
  return JSON.parse(JSON.stringify(data)) as RowsFixture;
}

function optionalRow(
  rows: SingaporeRowsFixture,
  field: OptionalCellField,
): Record<string, unknown> {
  const row =
    field === "ambition"
      ? rows.demand.accounts[0]
      : rows.positioning.rivals[0];
  if (row === null || typeof row !== "object" || Array.isArray(row))
    throw new Error(`expected a synthetic object row for ${field}`);
  return row as Record<string, unknown>;
}

function rowsWithOptionalCells(
  cellCase: "string" | "missing" | "null",
): RowsFixture {
  const rows = cloneRowsFixture();
  for (const field of OPTIONAL_CELL_FIELDS) {
    const row = optionalRow(rows.singapore, field);
    if (cellCase === "missing") delete row[field];
    else row[field] = cellCase === "null" ? null : `Synthetic ${field}`;
  }
  return rows;
}

function expectWithheldEmptyAggregate(result: ReturnType<typeof loadAccountVisionRows>): void {
  expect(result.singapore.mode).toBe("aggregate");
  if (result.singapore.mode !== "aggregate") throw new Error("expected aggregate fallback");
  const emptyTally = {
    accounts: null,
    advisory: null,
    localIt: null,
    globalIt: null,
    price: null,
  };
  expect(result.singapore.counts.tiers).toEqual(
    ["diamond", "portfolio", "foundation", "opportunistic"].map((tier) => ({
      tier,
      ...emptyTally,
    })),
  );
  expect(result.singapore.counts.total).toEqual(emptyTally);
  expect(result.singapore.counts.demand).toEqual({ accounts: null, withAmbition: null });
  expect(result.graduates).toBeNull();
}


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
  return [...new Set(named)];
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
      const result = loadRows(env);
      expect(result.enabled).toBe(false);
      expect(result.singapore.mode).toBe("aggregate");
    }
  });

  it("returns the named rows and the graduates source when the flag is true", () => {
    const result = loadRows({ [ACCOUNT_VISION_ROWS_ENV]: "true" });
    expect(result.enabled).toBe(true);
    if (result.singapore.mode !== "rows") throw new Error("expected the rows view");
    expect(result.singapore.rows.positioning.rivals).toHaveLength(14);
    expect(result.graduates).toEqual(data.graduates);
  });

  it("returns no account or firm name and no graduates copy when the flag is off", () => {
    const result = loadRows({ [ACCOUNT_VISION_ROWS_ENV]: "false" });
    expect(mentionsHeldName(JSON.stringify(result))).toBeUndefined();
    expect(result.graduates).toBeNull();
  });

  it("withholds an empty aggregate when the private rows source is missing with the flag off", () => {
    const result = loadAccountVisionRows({
      [ACCOUNT_VISION_ROWS_ENV]: "false",
      BETTY_PRIVATE_SINGAPORE_ROWS_FILE: "/missing/synthetic-fixture.json",
    });

    expect(result.singapore.mode).toBe("aggregate");
    expect(result.graduates).toBeNull();
    if (result.singapore.mode !== "aggregate") throw new Error("expected aggregate fallback");
    expect(result.singapore.counts.demand).toEqual({ accounts: null, withAmbition: null });
    expect(result.singapore.counts.total).toEqual({
      accounts: null,
      advisory: null,
      localIt: null,
      globalIt: null,
      price: null,
    });
  });

  it("uses a withheld empty aggregate when the enabled rows source is missing", () => {
    const result = loadAccountVisionRows({
      [ACCOUNT_VISION_ROWS_ENV]: "true",
      BETTY_PRIVATE_SINGAPORE_ROWS_FILE: "/missing/synthetic-fixture.json",
    });

    expect(result.enabled).toBe(true);
    expect(result.singapore.mode).toBe("aggregate");
    expect(result.graduates).toBeNull();
  });

  it("uses a withheld empty aggregate when private rows are malformed", () => {
    const result = loadAccountVisionRows({
      [ACCOUNT_VISION_ROWS_ENV]: "false",
      BETTY_PRIVATE_SINGAPORE_ROWS_FILE: malformedPath,
    });
    expect(result.singapore.mode).toBe("aggregate");
    if (result.singapore.mode !== "aggregate") throw new Error("expected aggregate fallback");
    expect(result.singapore.counts.demand).toEqual({ accounts: null, withAmbition: null });
    expect(result.graduates).toBeNull();
  });

  it("derives the flag-off aggregate from the configured synthetic private rows", () => {
    const result = loadRows({ [ACCOUNT_VISION_ROWS_ENV]: "false" });
    expect(result.enabled).toBe(false);
    expect(result.singapore.mode).toBe("aggregate");
    if (result.singapore.mode !== "aggregate") throw new Error("expected aggregate view");
    expect(result.singapore.counts).toEqual(aggregateSingapore(data.singapore));
    expect(result.graduates).toBeNull();
  });

  it("masks counts under five as <5, and withholds each total a masked part feeds", () => {
    const counts = aggregateSingapore(data.singapore);
    expect(counts.tiers.map((row) => [row.tier, row.accounts])).toEqual([
      ["diamond", "<5"],
      ["portfolio", 5],
      ["foundation", 5],
      ["opportunistic", "<5"],
    ]);
    // Every column with a masked class has its total withheld. Price totals 2, which is <5 itself.
    expect(counts.total).toEqual({
      accounts: null,
      advisory: null,
      localIt: null,
      globalIt: null,
      price: "<5",
    });
    expect(counts.demand).toEqual({ accounts: "<5", withAmbition: "<5" });
  });

  it("withholds a total with a masked part, and keeps a total whose parts are all shown", () => {
    // Five rivals in each class hold an advisory role, so that column is shown in full.
    // Local IT is held by 5, 5, 5 and 4 rivals, so the last class is masked and its total withheld.
    const localItByTier = { diamond: 5, portfolio: 5, foundation: 5, opportunistic: 4 };
    type TierName = keyof typeof localItByTier;
    const rival = (tier: TierName, i: number) => ({
      account: `${tier} ${i}`,
      tier,
      advisory: "x",
      ...(i < localItByTier[tier] ? { localIt: "y" } : {}),
    });
    const rivals = (Object.keys(localItByTier) as TierName[]).flatMap((tier) =>
      Array.from({ length: 5 }, (_, i) => rival(tier, i)),
    );
    const counts = aggregateSingapore({
      ...data.singapore,
      positioning: { ...data.singapore.positioning, rivals },
    });
    expect(counts.total).toEqual({
      accounts: 20,
      advisory: 20,
      localIt: null,
      globalIt: "<5",
      price: "<5",
    });
  });

  const malformedOptionalCells: Array<[OptionalCellField, unknown]> = [
    ["ambition", { unexpected: "object" }],
    ["advisory", { unexpected: "object" }],
    ["localIt", 7],
    ["globalIt", false],
    ["price", ["unexpected", "array"]],
  ];

  for (const [field, invalidCell] of malformedOptionalCells) {
    for (const enabled of [false, true]) {
      it(`withholds malformed optional ${field} with rows ${enabled ? "enabled" : "disabled"}`, () => {
        const rows = cloneRowsFixture();
        optionalRow(rows.singapore, field)[field] = invalidCell;
        writeFileSync(optionalRowsPath, JSON.stringify(rows), "utf8");

        const result = loadAccountVisionRows({
          ...TEST_ROWS_ENV,
          [ACCOUNT_VISION_ROWS_ENV]: enabled ? "true" : "false",
          BETTY_PRIVATE_SINGAPORE_ROWS_FILE: optionalRowsPath,
        });

        expect(result.enabled).toBe(enabled);
        expectWithheldEmptyAggregate(result);
      });
    }
  }

  for (const cellCase of ["string", "missing", "null"] as const) {
    for (const enabled of [false, true]) {
      it(`accepts ${cellCase} optional cells with rows ${enabled ? "enabled" : "disabled"}`, () => {
        const rows = rowsWithOptionalCells(cellCase);
        writeFileSync(optionalRowsPath, JSON.stringify(rows), "utf8");

        const result = loadAccountVisionRows({
          ...TEST_ROWS_ENV,
          [ACCOUNT_VISION_ROWS_ENV]: enabled ? "true" : "false",
          BETTY_PRIVATE_SINGAPORE_ROWS_FILE: optionalRowsPath,
        });

        expect(result.enabled).toBe(enabled);
        if (enabled) {
          expect(result.singapore.mode).toBe("rows");
          if (result.singapore.mode !== "rows") throw new Error("expected rows view");
          for (const field of OPTIONAL_CELL_FIELDS) {
            const row = optionalRow(rows.singapore, field);
            const shownRow = optionalRow(result.singapore.rows, field);
            if (cellCase === "missing")
              expect(Object.prototype.hasOwnProperty.call(shownRow, field)).toBe(false);
            else expect(shownRow[field]).toBe(cellCase === "null" ? null : `Synthetic ${field}`);
            expect(row[field]).toBe(cellCase === "missing" ? undefined : shownRow[field]);
          }
          expect(result.graduates).toEqual(data.graduates);
        } else {
          expect(result.singapore.mode).toBe("aggregate");
          if (result.singapore.mode !== "aggregate") throw new Error("expected aggregate view");
          expect(result.singapore.counts.total.accounts).not.toBeNull();
          expect(result.singapore.counts.demand.accounts).not.toBeNull();
          expect(result.graduates).toBeNull();
        }
      });
    }
  }

  it("reads the process environment when it is called without an environment", () => {
    expect(typeof loadRows().enabled).toBe("boolean");
  });
});
