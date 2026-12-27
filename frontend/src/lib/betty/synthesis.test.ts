import { describe, expect, it, vi } from "vitest";

import type { AggregateRow } from "./native-aggregate";
import { BettyTableError, readBettyRows } from "./tables-source";
import { buildSynthesisData, fetchBettySynthesis } from "./synthesis";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

function row(
  country: string,
  slice: string,
  key: string,
  values: Record<string, unknown>,
  withheld = false,
): AggregateRow {
  return { country, slice, key, withheld, values };
}

const count = (value: number | null) => ({ count: value });

/** Synthetic: SG is complete, TH's headcount is under the small-cell floor, ID has no headcount. */
function fixture(): AggregateRow[] {
  return [
    row("SG", "headcount", "employees", { ...count(6), label: "Included workforce" }),
    row("SG", "headcountMix", "Unclassified", count(9)),
    row("SG", "headcountMix", "Analyst", count(3)),
    row("SG", "marketDemand", "postings", { ...count(11), label: "Job postings" }),
    row("SG", "freshness", "latest", { latest_snapshot_date: "2026-11-01" }),
    row("TH", "headcount", "employees", count(4)),
    row("MY", "headcount", "employees", count(7)),
    row("ID", "marketDemand", "postings", count(20)),
  ];
}

describe("buildSynthesisData", () => {
  it("publishes the hero counts and the recorded snapshot date", () => {
    const data = buildSynthesisData(fixture(), "SG");
    expect(data.hero.includedWorkforce).toEqual({ kind: "value", text: "6" });
    expect(data.hero.marketDemand).toEqual({ kind: "value", text: "11" });
    expect(data.hero.lastUpdated).toEqual({ kind: "date", iso: "2026-11-01" });
  });

  it("builds the five fundamentals, live where the aggregate carries them", () => {
    const { fundamentals } = buildSynthesisData(fixture(), "SG");
    expect(fundamentals).toEqual([
      { label: "headcountMix", value: { kind: "value", text: "6" }, detail: "Unclassified 9" },
      {
        label: "capabilityCoverage",
        value: { kind: "sourceCopy", key: "coverageReview" },
        detail: "",
        detailKey: "capabilityEvidenceLimited",
      },
      {
        label: "demandSignals",
        value: { kind: "value", text: "11" },
        detail: "Job postings",
      },
      {
        label: "actionMix",
        value: { kind: "sourceCopy", key: "coverageReview" },
        detail: "",
        detailKey: "actionOptionsLimited",
      },
      {
        label: "sourceStatus",
        value: { kind: "date", iso: "2026-11-01" },
        detail: "",
        detailKey: "latestSnapshot",
      },
    ]);
  });

  it("withholds every peer share and the nearest peer when one headcount is withheld", () => {
    const { peers, closestPeer } = buildSynthesisData(fixture(), "SG");
    expect(peers).toEqual([
      { code: "TH", headcount: { kind: "withheld" }, share: { kind: "withheld" } },
      { code: "MY", headcount: { kind: "value", text: "7" }, share: { kind: "withheld" } },
      { code: "ID", headcount: { kind: "withheld" }, share: { kind: "withheld" } },
    ]);
    expect(closestPeer).toBeNull();
  });

  it("leaves the selected country out of its peers, and names the nearest by headcount", () => {
    const rows = [
      row("SG", "headcount", "employees", count(6)),
      row("TH", "headcount", "employees", count(10)),
      row("MY", "headcount", "employees", count(7)),
      row("ID", "headcount", "employees", count(5000)),
    ];
    const home = buildSynthesisData(rows, "SG");
    expect(home.peers.map((peer) => peer.code)).toEqual(["TH", "MY", "ID"]);
    expect(home.peers[2]).toEqual({
      code: "ID",
      headcount: { kind: "value", text: "5,000" },
      share: { kind: "value", text: "100%" },
    });
    expect(home.closestPeer).toBe("MY");
    expect(buildSynthesisData(rows, "ID").closestPeer).toBe("TH");
  });

  it("withholds a missing headcount, and a snapshot date the policy keeps back", () => {
    const data = buildSynthesisData(fixture(), "ID");
    expect(data.hero.includedWorkforce).toEqual({ kind: "withheld" });
    expect(data.hero.lastUpdated).toEqual({ kind: "withheld" });
    expect(data.fundamentals.at(-1)?.value).toEqual({ kind: "withheld" });
  });
});

describe("fetchBettySynthesis", () => {
  it("reads the approved aggregate and builds the view for one country", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([
      {
        country_code: "SG",
        sector_scope: "all",
        slice_key: "headcount",
        row_key: "employees",
        payload: { label: "Included workforce", metric: "employees", count: 8 },
        withheld: false,
        scope_marker: false,
      } as never,
    ]);
    const data = await fetchBettySynthesis("SG");
    expect(data?.hero.includedWorkforce).toEqual({ kind: "value", text: "8" });
    expect(readBettyRows).toHaveBeenCalledWith("agg_synthesis_native", expect.any(Object));
  });

  it("returns null when the aggregate table is not imported yet", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(
      new BettyTableError('"Betty · agg_synthesis_native" is not in AgenticOS Tables'),
    );
    await expect(fetchBettySynthesis("SG")).resolves.toBeNull();
  });

  it("keeps any other read failure as an error", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(new Error("network down"));
    await expect(fetchBettySynthesis("SG")).rejects.toThrow("network down");
  });
});
