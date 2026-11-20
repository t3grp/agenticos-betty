import { describe, expect, it, vi } from "vitest";

import type { AggregateRow } from "./native-aggregate";
import { BettyTableError, readBettyRows } from "./tables-source";
import {
  buildSynthesisData,
  fetchBettySynthesis,
  isSynthesisTableId,
  SYNTHESIS_PANELS,
  SYNTHESIS_TABLE_IDS,
} from "./synthesis";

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

/** A fixture where SG has every chapter, TH is withheld, MY is visible, and ID has no rows. */
function fixture(): AggregateRow[] {
  return [
    row("SG", "headcount", "employees", { ...count(6), label: "Included workforce" }),
    row("SG", "headcountMix", "Unclassified", count(9)),
    row("SG", "headcountMix", "Analyst", count(3)),
    row("SG", "headcountMix", "Manager", count(5)),
    row("SG", "headcountMix", "MD", count(7)),
    row("SG", "marketDemand", "postings", { ...count(11), label: "Job postings" }),
    row("SG", "marketDemand", "unlabelled", count(2)),
    row("SG", "freshness", "latest", {
      latest_snapshot_date: "2026-11-01",
      latest_ingested_at: "2026-11-02T09:00:00Z",
    }),
    row("SG", "dataStatus", "atp_hc_fact/files", {
      label: "atp_hc_fact",
      metric: "files",
      ...count(1),
    }),
    row("SG", "dataStatus", "atp_hc_fact/findings", {
      label: "atp_hc_fact",
      metric: "findings",
      ...count(7),
    }),
    row("SG", "dataStatus", "atp_hc_fact/critical", {
      label: "atp_hc_fact",
      metric: "critical",
      ...count(6),
    }),
    row("SG", "dataStatus", "skills/files", { label: "skills", metric: "files", ...count(6) }),
    row("SG", "dataStatus", "skills/findings", {
      label: "skills",
      metric: "findings",
      ...count(2),
    }),
    row("SG", "dataStatus", "skills/critical", {
      label: "skills",
      metric: "critical",
      ...count(2),
    }),
    row("SG", "evidence", "withLink", { label: "Cards with an evidence link", ...count(6) }),
    row("SG", "evidence", "noLink", { ...count(2) }),
    row("SG", "governance", "error", count(6)),
    row("SG", "governance", "warning", count(2)),
    row("TH", "headcount", "employees", count(4)),
    row("MY", "headcount", "employees", count(7)),
    row("ID", "marketDemand", "postings", count(20)),
  ];
}

describe("SYNTHESIS_PANELS", () => {
  it("lists every panel of the source report, with five held views linked to #100", () => {
    expect(SYNTHESIS_PANELS).toHaveLength(28);
    const gated = SYNTHESIS_PANELS.filter((panel) => panel.status === "gated").map(
      (panel) => panel.id,
    );
    expect(gated).toEqual([
      "hero.actions",
      "score.actionCapacity",
      "signal.actionLever",
      "signal.actionBacklog",
      "chapter.actionMix",
    ]);
  });

  it("gives every gap and partial panel a stated reason, and every ported panel none", () => {
    for (const panel of SYNTHESIS_PANELS) {
      if (panel.status === "ported") expect(panel.reason).toBeNull();
      else expect(panel.reason).not.toBeNull();
    }
  });
});

describe("buildSynthesisData", () => {
  it("publishes the hero counts and the recorded snapshot date", () => {
    const data = buildSynthesisData(fixture(), "SG");
    expect(data.hero.includedWorkforce).toEqual({ kind: "value", text: "6" });
    expect(data.hero.marketDemand).toEqual({ kind: "value", text: "11" });
    expect(data.hero.lastUpdated).toEqual({ kind: "value", text: "2026-11-01" });
  });

  it("marks the fundamentals panel partial, with the source's own pending wording", () => {
    expect(SYNTHESIS_PANELS.find((panel) => panel.id === "fundamentals.rows")).toEqual({
      id: "fundamentals.rows",
      status: "partial",
      reason: "substitution",
    });
  });

  it("builds the five fundamentals, live where the aggregate carries them", () => {
    const { fundamentals } = buildSynthesisData(fixture(), "SG");
    expect(fundamentals).toEqual([
      { label: "Headcount mix", value: { kind: "value", text: "6" }, detail: "Unclassified 9" },
      {
        label: "Capability coverage",
        value: { kind: "value", text: "Coverage review" },
        detail: "Capability evidence is limited in the current report scope",
      },
      {
        label: "Demand signals",
        value: { kind: "value", text: "11" },
        detail: "Job postings",
      },
      {
        label: "Action mix",
        value: { kind: "value", text: "Coverage review" },
        detail: "Build, buy, borrow, and rent options are limited in the current report scope",
      },
      {
        label: "Source status",
        value: { kind: "value", text: "2026-11-01" },
        detail: "Visible evidence and governance rows in the current view",
      },
    ]);
  });

  it("sorts the headcount mix by source level order and withholds a small level", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["chapter.headcountMix"];
    expect(rows.map((item) => item.label)).toEqual(["MD", "Manager", "Analyst", "Unclassified"]);
    expect(rows.map((item) => item.cells)).toEqual([
      [{ kind: "value", text: "7" }],
      [{ kind: "value", text: "5" }],
      [{ kind: "withheld" }],
      [{ kind: "value", text: "9" }],
    ]);
  });

  it("places a level the source order does not name after every known level", () => {
    const rows = [
      row("SG", "headcountMix", "Partner", count(8)),
      row("SG", "headcountMix", "Unclassified", count(9)),
    ];
    const table = buildSynthesisData(rows, "SG").tables["chapter.headcountMix"];
    expect(table.rows.map((item) => item.label)).toEqual(["Unclassified", "Partner"]);
  });

  it("withholds every peer share when one country's headcount is withheld", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["peers.countries"];
    expect(rows.map((item) => item.label)).toEqual(["SG", "TH", "MY", "ID"]);
    expect(rows[0]?.cells).toEqual([{ kind: "value", text: "6" }, { kind: "withheld" }]);
    expect(rows[2]?.cells[1]).toEqual({ kind: "withheld" });
  });

  it("computes each peer share once every country's headcount is published", () => {
    const rows = [
      row("SG", "headcount", "employees", count(6)),
      row("TH", "headcount", "employees", count(10)),
      row("MY", "headcount", "employees", count(7)),
      row("ID", "headcount", "employees", count(5)),
    ];
    const { rows: peers } = buildSynthesisData(rows, "SG").tables["peers.countries"];
    expect(peers.map((item) => item.cells[1])).toEqual([
      { kind: "value", text: "21%" },
      { kind: "value", text: "36%" },
      { kind: "value", text: "25%" },
      { kind: "value", text: "18%" },
    ]);
  });

  it("shows the source status with the warn key only where a critical count is visible", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["chapter.sourceStatus"];
    expect(rows).toEqual([
      {
        label: "atp_hc_fact",
        cells: [
          { kind: "withheld" },
          { kind: "value", text: "7" },
          { kind: "value", text: "6" },
          { kind: "key", key: "warn" },
        ],
      },
      {
        label: "skills",
        cells: [
          { kind: "value", text: "6" },
          { kind: "withheld" },
          { kind: "withheld" },
          { kind: "withheld" },
        ],
      },
    ]);
  });

  it("labels evidence coverage from the source and falls back to the row key", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["chapter.evidenceCoverage"];
    expect(rows.map((item) => item.label)).toEqual(["Cards with an evidence link", "noLink"]);
    expect(rows[1]?.cells).toEqual([{ kind: "withheld" }]);
  });

  it("lists governance checks by severity, withholding the small one", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["chapter.governance"];
    expect(rows).toEqual([
      { label: "error", cells: [{ kind: "value", text: "6" }] },
      { label: "warning", cells: [{ kind: "withheld" }] },
    ]);
  });

  it("falls back to the row key for an unlabelled demand row", () => {
    const { rows } = buildSynthesisData(fixture(), "SG").tables["chapter.demandSignals"];
    expect(rows.map((item) => item.label)).toEqual(["Job postings", "unlabelled"]);
    expect(rows[1]?.cells).toEqual([{ kind: "withheld" }]);
  });

  it("returns withheld values and empty tables for a country with no rows", () => {
    const data = buildSynthesisData(fixture(), "ID");
    expect(data.hero.includedWorkforce).toEqual({ kind: "withheld" });
    expect(data.hero.lastUpdated).toEqual({ kind: "notRecorded" });
    expect(data.tables["chapter.headcountMix"].rows).toEqual([]);
    expect(data.tables["chapter.governance"].rows).toEqual([]);
    expect(
      data.tables["peers.countries"].rows.every((item) => item.cells[1]?.kind === "withheld"),
    ).toBe(true);
  });
});

describe("isSynthesisTableId", () => {
  it("accepts the six table ids and rejects any other panel", () => {
    expect(SYNTHESIS_TABLE_IDS).toHaveLength(6);
    expect(isSynthesisTableId("chapter.governance")).toBe(true);
    expect(isSynthesisTableId("hero.actions")).toBe(false);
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
