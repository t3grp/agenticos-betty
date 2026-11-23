import { describe, expect, it, vi } from "vitest";

import type { AggregateRow } from "./native-aggregate";
import { BettyTableError, fetchInsightCards, readBettyRows } from "./tables-source";
import {
  buildInternalAgentQuestions,
  buildInternalData,
  fetchBettyInternal,
  INTERNAL_COUNTRY,
  INTERNAL_PANELS,
  INTERNAL_TABLE_IDS,
  isInternalTableId,
} from "./internal";
import type { BettyInsight } from "./types";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  fetchInsightCards: vi.fn(),
  BettyTableError: class extends Error {},
}));

function insight(overrides: Partial<BettyInsight> = {}): BettyInsight {
  return {
    headline: "Hiring is outpacing training",
    evidence: "Postings up",
    evidenceSummary: "Postings up",
    recommendation: "Fund the training pipeline",
    recommendedAction: "Fund the training pipeline",
    confidence: "High",
    reviewState: "validated",
    rbacScope: "SG",
    provenance: "why/atp_hc_fact",
    ...overrides,
  };
}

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

/** SG holds the view's rows; SEA rows sit in the same table and must not leak into the SG view. */
function fixture(): AggregateRow[] {
  return [
    row("SG", "cards", "approved", {
      label: "Approved insight cards",
      group_key: "cards",
      ...count(8),
    }),
    row("SG", "cards", "scored", { label: "Severity measured", group_key: "cards", ...count(6) }),
    row("SG", "cards", "notMeasured", {
      label: "Severity not measured",
      group_key: "cards",
      ...count(2),
    }),
    row("SG", "coverage", "withLink", {
      label: "Cards with an evidence link",
      group_key: "coverage",
      ...count(6),
    }),
    row("SG", "coverage", "noLink", {
      label: "Cards without an evidence link",
      group_key: "coverage",
      ...count(2),
    }),
    row("SG", "links", "validation/validated", {
      label: "Validation: validated",
      group_key: "validation",
      ...count(5),
    }),
    row("SG", "links", "validation/pending", {
      label: "Validation: pending",
      group_key: "validation",
      ...count(1),
    }),
    row("SG", "links", "evidence/source_row", {
      label: "Evidence type: source_row",
      group_key: "evidence",
      ...count(6),
    }),
    row("SG", "links", "source/resolved", {
      label: "Source resolved",
      group_key: "source",
      ...count(5),
    }),
    row("SG", "links", "source/unresolved", {
      label: "Source not found",
      group_key: "source",
      ...count(1),
    }),
    row("SG", "requirements", "priority/High", {
      label: "Priority High",
      group_key: "priority",
      ...count(7),
    }),
    row("SG", "requirements", "priority/Low", {
      label: "Priority Low",
      group_key: "priority",
      ...count(1),
    }),
    row("SG", "requirements", "horizon/FY27", {
      label: "Time horizon: FY27",
      group_key: "horizon",
      ...count(6),
    }),
    row("SG", "requirements", "horizon/FY28", {
      label: "Time horizon: FY28",
      group_key: "horizon",
      ...count(2),
    }),
    row("SG", "quality", "atp_hc_fact/files", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact/volume",
      metric: "sourceFiles",
      ...count(1),
    }),
    row("SG", "quality", "atp_hc_fact/rawRows", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact/volume",
      metric: "rawRows",
      ...count(120),
    }),
    row("SG", "quality", "atp_hc_fact/findings", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact/findings",
      metric: "findings",
      ...count(7),
    }),
    row("SG", "quality", "atp_hc_fact/critical", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact/findings",
      metric: "critical",
      ...count(6),
    }),
    row("SG", "quality", "skills/files", {
      label: "skills",
      group_key: "skills/volume",
      metric: "sourceFiles",
      ...count(6),
    }),
    row("SG", "quality", "skills/rawRows", {
      label: "skills",
      group_key: "skills/volume",
      metric: "rawRows",
      ...count(40),
    }),
    row("SG", "quality", "skills/findings", {
      label: "skills",
      group_key: "skills/findings",
      metric: "findings",
      ...count(0),
    }),
    row("SG", "quality", "skills/critical", {
      label: "skills",
      group_key: "skills/findings",
      metric: "critical",
      ...count(0),
    }),
    row("SG", "freshness", "atp_hc_fact/latest", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact",
      metric: "latest",
      latest_snapshot_date: "2026-11-01",
      latest_ingested_at: "2026-11-02T09:00:00Z",
    }),
    row("SG", "freshness", "atp_hc_fact/withoutDate", {
      label: "atp_hc_fact",
      group_key: "atp_hc_fact",
      metric: "withoutSnapshotDate",
      ...count(1),
    }),
    row("SG", "freshness", "skills/latest", {
      label: "skills",
      group_key: "skills",
      metric: "latest",
      latest_snapshot_date: null,
      latest_ingested_at: null,
    }),
    row("SG", "freshness", "skills/withoutDate", {
      label: "skills",
      group_key: "skills",
      metric: "withoutSnapshotDate",
      ...count(6),
    }),
    row("SEA", "cards", "approved", {
      label: "Approved insight cards",
      group_key: "cards",
      ...count(50),
    }),
    row("SEA", "requirements", "priority/High", {
      label: "Priority High",
      group_key: "priority",
      ...count(20),
    }),
  ];
}

describe("INTERNAL_PANELS", () => {
  it("lists the fourteen source panels", () => {
    expect(INTERNAL_PANELS).toHaveLength(14);
  });

  it("gates the row-level panels on #100, as the M16 panels are", () => {
    const gated = INTERNAL_PANELS.filter((panel) => panel.status === "gated");
    expect(gated.map((panel) => panel.id)).toEqual([
      "cards.rows",
      "evidence.links",
      "requirements.skills",
    ]);
    expect(gated.every((panel) => panel.reason === "gated")).toBe(true);
  });

  it("keeps the other held panels as gaps with a stated reason", () => {
    const held = INTERNAL_PANELS.filter((panel) => panel.status === "gap").map((panel) => panel.id);
    expect(held).toEqual(["pending.notOnPage"]);
  });

  it("marks the agent questions partial, since the skill name behind the third is not in the aggregate", () => {
    expect(INTERNAL_PANELS.find((panel) => panel.id === "answers.questions")).toEqual({
      id: "answers.questions",
      status: "partial",
      reason: "substitution",
    });
  });
});

describe("buildInternalData", () => {
  it("uses only the SG scope, so SEA rows never reach the view", () => {
    expect(INTERNAL_COUNTRY).toBe("SG");
    const { tables } = buildInternalData(fixture());
    expect(tables["cards.summary"].rows.map((item) => item.cells)).toEqual([
      [{ kind: "value", text: "8" }],
      [{ kind: "value", text: "6" }],
      [{ kind: "withheld" }],
    ]);
    expect(tables["requirements.priority"].rows.map((item) => item.cells)).toEqual([
      [{ kind: "value", text: "7" }],
      [{ kind: "withheld" }],
    ]);
  });

  it("builds coverage, validation, evidence type and source tables from their groups", () => {
    const { tables } = buildInternalData(fixture());
    expect(tables["evidence.coverage"].rows.map((item) => item.label)).toEqual([
      "Cards with an evidence link",
      "Cards without an evidence link",
    ]);
    expect(tables["evidence.validation"].rows.map((item) => item.cells)).toEqual([
      [{ kind: "value", text: "5" }],
      [{ kind: "withheld" }],
    ]);
    expect(tables["evidence.type"].rows.map((item) => item.label)).toEqual([
      "Evidence type: source_row",
    ]);
    expect(tables["evidence.source"].rows.map((item) => item.label)).toEqual([
      "Source resolved",
      "Source not found",
    ]);
  });

  it("labels an unlabelled row by its row key", () => {
    const { tables } = buildInternalData([row("SG", "cards", "approved", count(8))]);
    expect(tables["cards.summary"].rows.map((item) => item.label)).toEqual(["approved"]);
  });

  it("orders requirements by horizon and withholds the small time-horizon cell", () => {
    const { tables } = buildInternalData(fixture());
    expect(tables["requirements.horizon"].rows).toEqual([
      { label: "Time horizon: FY27", cells: [{ kind: "value", text: "6" }] },
      { label: "Time horizon: FY28", cells: [{ kind: "withheld" }] },
    ]);
  });

  it("gives each source family its volume, its findings, and a status only where critical findings show", () => {
    const { rows } = buildInternalData(fixture()).tables["quality.byFamily"];
    expect(rows).toEqual([
      {
        label: "atp_hc_fact",
        cells: [
          { kind: "withheld" },
          { kind: "value", text: "120" },
          { kind: "value", text: "7" },
          { kind: "value", text: "6" },
          { kind: "key", key: "warn" },
        ],
      },
      {
        label: "skills",
        cells: [
          { kind: "value", text: "6" },
          { kind: "value", text: "40" },
          { kind: "withheld" },
          { kind: "withheld" },
          { kind: "withheld" },
        ],
      },
    ]);
  });

  it("publishes dates from the source, marks a missing date as not recorded, and withholds small file counts", () => {
    const { rows } = buildInternalData(fixture()).tables["freshness.byFamily"];
    expect(rows).toEqual([
      {
        label: "atp_hc_fact",
        cells: [
          { kind: "value", text: "2026-11-01" },
          { kind: "value", text: "2026-11-02T09:00:00Z" },
          { kind: "withheld" },
        ],
      },
      {
        label: "skills",
        cells: [{ kind: "notRecorded" }, { kind: "notRecorded" }, { kind: "value", text: "6" }],
      },
    ]);
  });

  it("returns empty tables when the table holds no SG rows", () => {
    const { tables } = buildInternalData([]);
    for (const id of INTERNAL_TABLE_IDS) expect(tables[id].rows).toEqual([]);
  });

  it("summarises provenance across families, withholding the file total while any count is withheld", () => {
    const { provenance } = buildInternalData(fixture());
    expect(provenance).toEqual({
      families: 2,
      latestSnapshot: "2026-11-01",
      latestIngested: "2026-11-02T09:00:00Z",
      filesWithoutDate: null,
    });
  });

  it("totals files without a date once every family's count is published", () => {
    const rows = [
      row("SG", "freshness", "alpha/latest", {
        label: "alpha",
        metric: "latest",
        latest_snapshot_date: "2026-11-01",
        latest_ingested_at: "2026-11-02T09:00:00Z",
      }),
      row("SG", "freshness", "alpha/withoutDate", {
        label: "alpha",
        metric: "withoutSnapshotDate",
        ...count(6),
      }),
      row("SG", "freshness", "beta/latest", {
        label: "beta",
        metric: "latest",
        latest_snapshot_date: "2026-10-15",
        latest_ingested_at: null,
      }),
      row("SG", "freshness", "beta/withoutDate", {
        label: "beta",
        metric: "withoutSnapshotDate",
        ...count(7),
      }),
    ];
    expect(buildInternalData(rows).provenance).toEqual({
      families: 2,
      latestSnapshot: "2026-11-01",
      latestIngested: "2026-11-02T09:00:00Z",
      filesWithoutDate: 13,
    });
  });
});

describe("buildInternalAgentQuestions", () => {
  it("answers from the top insight, with the source's own fallback for the missing skill name", () => {
    expect(buildInternalAgentQuestions([insight()])).toEqual([
      {
        question: "What is the strongest workforce planning signal right now?",
        answer: "Hiring is outpacing training",
        source: "Approved insight stream",
      },
      {
        question: "What action should leadership discuss first?",
        answer: "Fund the training pipeline",
        source: "Recommendation stream",
      },
      {
        question: "Which emerging capability needs action?",
        answer: "Emerging requirements are being tracked.",
        source: "World Tomorrow requirements",
      },
      {
        question: "Can this answer be traced?",
        answer: "why/atp_hc_fact",
        source: "Why path",
      },
    ]);
  });

  it("falls back to the source's no-signal answers when the stream is empty", () => {
    const questions = buildInternalAgentQuestions([]);
    expect(questions.map((item) => item.answer)).toEqual([
      "No approved signal is available.",
      "Use the highest impact workforce signal.",
      "Emerging requirements are being tracked.",
      "No provenance path is available.",
    ]);
  });
});

describe("isInternalTableId", () => {
  it("accepts the nine table ids and rejects a held panel", () => {
    expect(INTERNAL_TABLE_IDS).toHaveLength(9);
    expect(isInternalTableId("quality.byFamily")).toBe(true);
    expect(isInternalTableId("answers.questions")).toBe(false);
  });
});

describe("fetchBettyInternal", () => {
  it("reads the approved aggregate and builds the SG view", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([
      {
        country_code: "SG",
        sector_scope: "all",
        slice_key: "cards",
        row_key: "approved",
        payload: {
          label: "Approved insight cards",
          group_key: "cards",
          metric: "approved",
          count: 9,
        },
        withheld: false,
        scope_marker: false,
      } as never,
    ]);
    vi.mocked(fetchInsightCards).mockResolvedValue([insight()]);
    const data = await fetchBettyInternal();
    expect(data?.tables["cards.summary"].rows[0]?.cells).toEqual([{ kind: "value", text: "9" }]);
    expect(data?.questions[0]?.answer).toBe("Hiring is outpacing training");
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_internal_native",
      expect.objectContaining({
        filters: expect.arrayContaining([{ column: "country_code", op: "eq", value: "SG" }]),
      }),
    );
    expect(fetchInsightCards).toHaveBeenCalledWith({ country: "SG", sector: "all" });
  });

  it("falls back to no-signal answers when the insight stream is not imported yet", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([]);
    vi.mocked(fetchInsightCards).mockRejectedValue(
      new BettyTableError('"Betty · insight_card_stream" is not in AgenticOS Tables'),
    );
    const data = await fetchBettyInternal();
    expect(data).not.toBeNull();
    expect(data?.questions[0]?.answer).toBe("No approved signal is available.");
  });

  it("keeps a stream read failure as an error", async () => {
    vi.mocked(readBettyRows).mockResolvedValue([]);
    vi.mocked(fetchInsightCards).mockRejectedValue(new Error("network down"));
    await expect(fetchBettyInternal()).rejects.toThrow("network down");
  });

  it("returns null when the aggregate table is not imported yet", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(
      new BettyTableError('"Betty · agg_internal_native" is not in AgenticOS Tables'),
    );
    await expect(fetchBettyInternal()).resolves.toBeNull();
  });

  it("keeps any other read failure as an error", async () => {
    vi.mocked(readBettyRows).mockRejectedValue(new Error("network down"));
    await expect(fetchBettyInternal()).rejects.toThrow("network down");
  });
});
