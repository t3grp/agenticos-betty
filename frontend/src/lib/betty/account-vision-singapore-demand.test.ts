import { describe, expect, it, vi } from "vitest";

import { fetchSingaporeDemand } from "./account-vision-singapore-demand";
import { BettyTableError, readBettyRows } from "./tables-source";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

type Payload = Record<string, unknown>;

/** One producer row. Every value in this file is synthetic. */
function row(label: string, metric: string, payload: Payload, withheld = false) {
  return {
    country_code: "SG",
    sector_scope: "all",
    slice_key: label === "snapshot" ? "snapshot" : "families",
    row_key: `${label}.${metric}`,
    payload: { label, metric, ...payload },
    withheld,
    scope_marker: false,
  };
}

const total = (count: number | null, withheld = false) => row("total", "open", { count }, withheld);
const open = (family: string, count: number | null, withheld = false) =>
  row(family, "open", { count }, withheld);
const metric = (family: string, name: string, count: number | null, withheld = false) =>
  row(family, name, { count }, withheld);
const share = (family: string, percent: number | null, withheld = false) =>
  row(family, "share", { percent }, withheld);
const asOf = (value: unknown) => row("snapshot", "asOf", { as_of: value });

async function load(rows: ReturnType<typeof row>[]) {
  vi.mocked(readBettyRows).mockResolvedValue(rows as never);
  return fetchSingaporeDemand();
}

describe("fetchSingaporeDemand", () => {
  it("reads the Singapore aggregate", async () => {
    await load([]);
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_sg_account_vision_native",
      expect.objectContaining({
        filters: expect.arrayContaining([{ column: "country_code", op: "eq", value: "SG" }]),
      }),
    );
  });

  it("returns published cells and the snapshot date, without the total or the date as families", async () => {
    const demand = await load([
      total(100),
      asOf("2000-01-02"),
      open("alpha", 20),
      share("alpha", 20),
      metric("alpha", "critical", 8),
      metric("alpha", "over90", 6),
    ]);
    expect(demand).toEqual({
      asOf: "2000-01-02",
      families: { alpha: { open: 20, share: 20, critical: 8, over90: 6 } },
    });
  });

  it("blanks every cell of a withheld family, metrics included", async () => {
    const demand = await load([
      total(100),
      open("alpha", null, true),
      share("alpha", 20),
      metric("alpha", "critical", 8),
      metric("alpha", "over90", 6),
    ]);
    expect(demand?.families.alpha).toEqual({
      open: null,
      share: null,
      critical: null,
      over90: null,
    });
  });

  it.each([3, 0])("blanks a family count of %s, under the small-cell rule", async (count) => {
    const demand = await load([total(100), open("alpha", count), share("alpha", count)]);
    expect(demand?.families.alpha?.open).toBeNull();
    expect(demand?.families.alpha?.share).toBeNull();
  });

  it("blanks a family when the rest of the total is one to four", async () => {
    const demand = await load([total(22), open("alpha", 20), share("alpha", 91)]);
    expect(demand?.families.alpha).toMatchObject({ open: null, share: null });
  });

  it("keeps a family that is the whole total", async () => {
    const demand = await load([total(20), open("alpha", 20)]);
    expect(demand?.families.alpha?.open).toBe(20);
  });

  it("blanks a metric under five, a zero metric and a metric the rest of its family hides", async () => {
    const demand = await load([
      total(100),
      open("alpha", 20),
      metric("alpha", "critical", 4),
      metric("alpha", "over90", 18),
      open("beta", 20),
      metric("beta", "critical", 0),
      metric("beta", "over90", 20),
    ]);
    expect(demand?.families.alpha).toMatchObject({ critical: null, over90: null });
    expect(demand?.families.beta).toMatchObject({ critical: null, over90: 20 });
  });

  it("keeps the family count when the total is withheld, and blanks the share", async () => {
    const demand = await load([total(null, true), open("alpha", 20), share("alpha", 20)]);
    expect(demand?.families.alpha).toMatchObject({ open: 20, share: null });
  });

  it("keeps the family count when the total row is absent", async () => {
    const demand = await load([open("alpha", 20), share("alpha", 20)]);
    expect(demand?.families.alpha).toMatchObject({ open: 20, share: null });
  });

  it("blanks a share that is withheld, missing or not a number", async () => {
    const demand = await load([
      total(100),
      open("alpha", 20),
      share("alpha", 20, true),
      open("beta", 20),
      open("gamma", 20),
      share("gamma", null),
    ]);
    expect(demand?.families.alpha?.share).toBeNull();
    expect(demand?.families.beta?.share).toBeNull();
    expect(demand?.families.gamma?.share).toBeNull();
  });

  it.each([
    ["absent", []],
    ["not a date", [asOf("a long time ago")]],
    ["not text", [asOf(20000102)]],
  ])("returns a null date when the snapshot is %s", async (_name, rows) => {
    expect((await load(rows))?.asOf).toBeNull();
  });

  it("returns null when the aggregate table is not imported yet", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(
      new BettyTableError('"Betty · agg_sg_account_vision_native" is not in AgenticOS Tables'),
    );
    await expect(fetchSingaporeDemand()).resolves.toBeNull();
  });

  it("keeps any other read failure as an error", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(new Error("network down"));
    await expect(fetchSingaporeDemand()).rejects.toThrow("network down");
  });
});
