import { describe, expect, it } from "vitest";

import type { BettyRow } from "./tables-source";
import { buildExecutiveAiData, buildMaturityPosture } from "./executive-ai";
import { executiveAiFixtureRows } from "./executive-ai-fixtures";

// i18n-exempt: synthetic aggregate rows for tests, not product copy.
function row(values: Record<string, unknown>): BettyRow {
  return {
    country_code: "SG",
    dataset_key: "m1.ai-insights",
    row_kind: "metric",
    row_key: "0001",
    group_key: null,
    label: "",
    code: null,
    text_value: null,
    number_value: null,
    flag_value: false,
    note: null,
    is_estimate: false,
    refreshed_at: "2026-11-20T00:00:00Z",
    ...values,
  } as BettyRow;
}

describe("maturity rows with loosely typed values", () => {
  it("reads a numeric string level and a 'true' flag, and nulls unknown trend and confidence", () => {
    const data = buildExecutiveAiData([
      row({
        dataset_key: "m1.ai-maturity-assessment",
        row_kind: "dimension",
        label: "literacy",
        code: "sideways",
        text_value: "Certain",
        number_value: "4",
        flag_value: "true",
      }),
    ]);
    expect(data.maturity?.dimensions[0]).toMatchObject({
      level: 4,
      trend: null,
      confidence: null,
      priorityGap: true,
    });
  });

  it.each([["not a number"], [""], [null], [Number.NaN]])(
    "skips a dimension whose level is %j",
    (value) => {
      const data = buildExecutiveAiData([
        row({
          dataset_key: "m1.ai-maturity-assessment",
          row_kind: "dimension",
          label: "literacy",
          number_value: value,
        }),
      ]);
      expect(data.maturity).toBeNull();
    },
  );

  it("ignores rows from another country and rows of another kind", () => {
    const data = buildExecutiveAiData([
      row({
        country_code: "MY",
        dataset_key: "m1.ai-maturity-assessment",
        row_kind: "dimension",
        label: "literacy",
        number_value: 3,
      }),
      row({ dataset_key: "m1.ai-maturity-assessment", row_kind: "note", label: "literacy" }),
    ]);
    expect(data.maturity).toBeNull();
  });

  it("keeps a missing stamp out of the newest-stamp filter", () => {
    const data = buildExecutiveAiData([
      row({
        dataset_key: "m1.ai-maturity-assessment",
        row_kind: "dimension",
        label: "literacy",
        number_value: 3,
        refreshed_at: null,
      }),
    ]);
    expect(data.refreshedAt).toBeNull();
    expect(data.maturity?.dimensions).toHaveLength(1);
  });
});

describe("buildMaturityPosture", () => {
  it("clamps the overall level into the rubric range", () => {
    const base = {
      key: "literacy",
      name: "AI literacy",
      sub: "Awareness",
      levelTag: "",
      trend: null,
      confidence: null,
      priorityGap: false,
    } as const;
    expect(buildMaturityPosture([{ ...base, level: 7 }]).overall).toBe(5);
    expect(buildMaturityPosture([{ ...base, level: -2 }]).overall).toBe(1);
  });
});

describe("AI-first statements", () => {
  const statement = (values: Record<string, unknown>) =>
    row({
      dataset_key: "m1.ai-first-questions",
      row_kind: "statement",
      row_key: "01",
      label: "Is the work shared?",
      ...values,
    });

  it("falls back to the scope the import holds when there are no SEA rows", () => {
    const data = buildExecutiveAiData([statement({ country_code: "SG", note: "ext" })]);
    expect(data.aiFirst?.scope).toBe("SG");
    expect(data.aiFirst?.statements[0]?.sources).toBe("ext");
  });

  it("skips an unlabelled statement and nulls unknown sources and confidence", () => {
    const data = buildExecutiveAiData([
      statement({ country_code: "SEA", label: "" }),
      statement({ country_code: "SEA", row_key: "02", note: "other", number_value: "x" }),
    ]);
    expect(data.aiFirst?.statements).toHaveLength(1);
    expect(data.aiFirst?.statements[0]).toMatchObject({ sources: null, confidence: null });
  });

  it("keeps the earlier scope when a statement row has no country", () => {
    const data = buildExecutiveAiData([
      statement({ country_code: "SG" }),
      statement({ country_code: "", row_key: "02" }),
    ]);
    expect(data.aiFirst?.scope).toBe("SG");
  });
});

describe("AI insights rows", () => {
  it("builds bars, fluency programmes and a column keyed by its row key", () => {
    const data = buildExecutiveAiData([
      row({ row_kind: "column", row_key: "col-a", group_key: "", label: "Adoption" }),
      row({
        row_kind: "bar",
        group_key: "col-a",
        label: "Weekly use",
        text_value: "31%",
        number_value: 31,
      }),
      row({ row_kind: "bar", group_key: "col-a", label: "Unmeasured", number_value: null }),
      row({
        row_kind: "programme",
        group_key: "fluency",
        label: "Deep skills",
        number_value: 400,
      }),
      row({ row_kind: "programme", group_key: "other", label: "Ignored", number_value: null }),
      row({ row_kind: "programme", group_key: "literacy", label: "Basics", number_value: null }),
      row({ row_kind: "headline", group_key: "other", label: "Ignored headline" }),
      row({ row_kind: "dumbbell", label: "Step", text_value: "Share", number_value: null }),
      row({ row_kind: "unknown-kind", label: "Ignored" }),
    ]);
    expect(data.insights?.columns).toEqual([
      {
        key: "col-a",
        title: "Adoption",
        listTitle: "",
        metrics: [],
        list: [],
        bars: [
          { label: "Weekly use", text: "31%", value: 31 },
          { label: "Unmeasured", text: "", value: null },
        ],
      },
    ]);
    expect(data.insights?.fluency).toEqual([{ label: "Deep skills", value: 400 }]);
    expect(data.insights?.literacy).toEqual([{ label: "Basics", value: null }]);
    expect(data.insights?.working).toEqual([]);
    expect(data.insights?.dumbbell).toEqual([
      { name: "Step", label: "Share", pct: null, note: "" },
    ]);
  });

  it("drops a column that never received a title and reports no insights without other content", () => {
    const data = buildExecutiveAiData([
      row({ row_kind: "metric", group_key: "orphan", label: "x", text_value: "1" }),
    ]);
    expect(data.insights).toBeNull();
  });

  it("flags an estimate when any current row is one", () => {
    const rows = executiveAiFixtureRows();
    const data = buildExecutiveAiData([{ ...rows[0], is_estimate: true } as BettyRow, ...rows]);
    expect(data.isEstimate).toBe(true);
  });
});
