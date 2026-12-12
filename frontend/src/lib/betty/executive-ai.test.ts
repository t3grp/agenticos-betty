import { describe, expect, it, vi } from "vitest";

import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
import {
  buildExecutiveAiData,
  buildMaturityRubricNames,
  buildMaturityPosture,
  fetchBettyExecutiveAi,
  maturityDimensionKey,
  type AiMaturityDimension,
} from "./executive-ai";
import { executiveAiFixtureData, executiveAiFixtureRows } from "./executive-ai-fixtures";

const rubricNames = buildMaturityRubricNames(
  (key) =>
    ({
      literacy: "AI literacy",
      fluency: "AI fluency depth",
      adoption: "AI adoption",
      trust: "Employee trust in AI transformation",
      teaming: "Human + AI teaming",
      learning: "Learning velocity",
      reinvention: "Workforce reinvention",
      evp: "EVP and talent attraction",
      culture: "Culture and leadership behaviours",
    })[key],
);

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

function dimension(overrides: Partial<AiMaturityDimension>): AiMaturityDimension {
  return {
    key: "literacy",
    level: 3,
    levelTag: "scaling",
    trend: "flat",
    confidence: "Medium",
    priorityGap: false,
    ...overrides,
  };
}

describe("buildMaturityPosture", () => {
  it("rounds the mean level and names strengths at the top and watch at the bottom", () => {
    const posture = buildMaturityPosture([
      dimension({ key: "literacy", level: 4 }),
      dimension({ key: "fluency", level: 2 }),
      dimension({ key: "adoption", level: 3 }),
    ]);
    expect(posture.overall).toBe(3);
    expect(posture.overallTag).toBe("scaling");
    expect(posture).toMatchObject({ bottom: 2, top: 4, uneven: true });
    expect(posture.strengths.map((row) => row.key)).toEqual(["literacy"]);
    expect(posture.watch.map((row) => row.key)).toEqual(["fluency"]);
  });

  it("names no strengths or watch when every dimension sits at one level", () => {
    const posture = buildMaturityPosture([
      dimension({ key: "literacy", level: 3 }),
      dimension({ key: "fluency", level: 3 }),
    ]);
    expect(posture).toMatchObject({ bottom: 3, top: 3, uneven: false });
    expect(posture.strengths).toEqual([]);
    expect(posture.watch).toEqual([]);
  });
});

describe("maturityDimensionKey", () => {
  it("matches rubric-name prefixes to stable keys and leaves other labels unresolved", () => {
    expect(maturityDimensionKey("AI Literacy", rubricNames)).toBe("literacy");
    expect(maturityDimensionKey("Employee Trust", rubricNames)).toBe("trust");
    expect(maturityDimensionKey("Something Else", rubricNames)).toBeNull();
    for (const label of ["Trust", "EVP & Talent", "Learning and Adoption"]) {
      expect(maturityDimensionKey(label, rubricNames)).toBeNull();
    }
  });
});

describe("buildExecutiveAiData", () => {
  it("builds maturity, AI-first and insights from the newest stamp only", () => {
    const rows = executiveAiFixtureRows();
    const stale = { ...rows[0], refreshed_at: "2026-11-19T00:00:00Z", number_value: 1 } as never;
    const data = buildExecutiveAiData([stale, ...rows], rubricNames);
    expect(data.refreshedAt).toBe("2026-11-20T00:00:00Z");
    expect(data.maturity?.dimensions.map((row) => row.key)).toEqual([
      "literacy",
      "fluency",
      "adoption",
    ]);
    expect(data.maturity?.dimensions[0]).toMatchObject({
      level: 4,
      levelTag: "advanced",
      trend: "up",
      confidence: "High",
      priorityGap: false,
    });
    expect(data.maturity?.posture.overall).toBe(3);
    expect(data.aiFirst?.scope).toBe("SEA");
    expect(data.aiFirst?.statements).toEqual([
      {
        num: "01",
        question: "Do people understand AI, or just use it?",
        betty: "ai_literacy_score",
        dimension: "AI Literacy",
        dimensionKey: "literacy",
        confidence: 72,
        gap: false,
        sources: "both",
      },
      {
        num: "02",
        question: "Can people do the hard AI work?",
        betty: "workforce_capability_score",
        dimension: "AI Fluency Depth",
        dimensionKey: "fluency",
        confidence: 48,
        gap: true,
        sources: "both",
      },
    ]);
    expect(data.insights?.columns).toEqual([
      {
        key: "literacy",
        title: "AI literacy",
        listTitle: "What the literacy data says",
        metrics: [{ label: "Verified literate", value: "62%" }],
        list: ["Most people can name the tools"],
        bars: [],
      },
    ]);
    expect(data.insights?.working).toEqual(["Training reach is wide"]);
    expect(data.insights?.fixing).toEqual(["Depth is thin at the top"]);
    expect(data.insights?.dumbbell).toEqual([
      { name: "Beginner", label: "Beginner share", pct: 74, note: "Share of AI-skilled people" },
    ]);
    expect(data.insights?.literacy).toEqual([{ label: "AI basics", value: 12000 }]);
    expect(data.isEstimate).toBe(false);
  });

  it("drops dimensions the rubric does not name, and levels outside 1–5", () => {
    const rows = executiveAiFixtureRows();
    const data = buildExecutiveAiData([
      ...rows,
      { ...rows[0], row_key: "0009", label: "unknown-key", number_value: 5 } as never,
      { ...rows[0], row_key: "0010", label: "literacy", number_value: 9 } as never,
    ]);
    expect(data.maturity?.dimensions).toHaveLength(3);
  });

  it("returns null sections when the aggregate holds no rows for them", () => {
    const data = buildExecutiveAiData([]);
    expect(data.maturity).toBeNull();
    expect(data.aiFirst).toBeNull();
    expect(data.insights).toBeNull();
    expect(data.refreshedAt).toBeNull();
  });
});

describe("fetchBettyExecutiveAi", () => {
  it("reads the AI reference aggregate in pages", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce(executiveAiFixtureRows() as never);
    const data = await fetchBettyExecutiveAi(rubricNames);
    expect(data).toEqual(executiveAiFixtureData(rubricNames));
    expect(readBettyRows).toHaveBeenCalledWith(
      "agg_m1_ai_reference",
      expect.objectContaining({ limit: 100, skip: 0 }),
    );
  });

  it("returns null when the aggregate table is not imported yet", async () => {
    vi.mocked(readBettyRows).mockRejectedValueOnce(
      new BettyTableError('"Betty · agg_m1_ai_reference" is not in AgenticOS Tables'),
    );
    await expect(fetchBettyExecutiveAi(rubricNames)).resolves.toBeNull();
  });

  it("keeps any other read failure as an error", async () => {
    vi.mocked(readBettyRows).mockRejectedValueOnce(new Error("network down"));
    await expect(fetchBettyExecutiveAi(rubricNames)).rejects.toThrow("network down");
  });

  /** One full page of aggregate rows: the same dimension row with distinct keys. */
  function fullPage(): BettyRow[] {
    const base = executiveAiFixtureRows()[0] as BettyRow;
    return Array.from({ length: 100 }, (_, index) => ({
      ...base,
      row_key: String(index).padStart(4, "0"),
    }));
  }

  it("reads exactly 1,000 rows without throwing", async () => {
    const mocked = vi.mocked(readBettyRows);
    mocked.mockClear();
    for (let page = 0; page < 10; page += 1) {
      mocked.mockResolvedValueOnce(fullPage() as never);
    }
    mocked.mockResolvedValueOnce([] as never);
    const data = await fetchBettyExecutiveAi(rubricNames);
    expect(data?.maturity?.dimensions).toHaveLength(1000);
    expect(mocked).toHaveBeenCalledTimes(11);
    expect(mocked).toHaveBeenLastCalledWith(
      "agg_m1_ai_reference",
      expect.objectContaining({ limit: 100, skip: 1000 }),
    );
  });

  it("refuses a 1,001st row instead of truncating", async () => {
    const mocked = vi.mocked(readBettyRows);
    mocked.mockClear();
    for (let page = 0; page < 10; page += 1) {
      mocked.mockResolvedValueOnce(fullPage() as never);
    }
    mocked.mockResolvedValueOnce([fullPage()[0]] as never);
    await expect(fetchBettyExecutiveAi(rubricNames)).rejects.toThrow(
      "exceeds the Tables paging bound",
    );
  });
});
