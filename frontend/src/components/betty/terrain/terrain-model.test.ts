import { describe, expect, it } from "vitest";
import {
  buildTerrainModel,
  isTerrainStepKey,
  stepSelection,
  terrainCellStats,
  terrainTier,
} from "./terrain-model";

const row = (capability: string, level: string, people: number | null) => ({
  capability,
  level,
  people,
});
const label = (column: string, short: boolean) => (short ? column.slice(0, 3) : column);
const LEVELS = ["Beginner", "Intermediate", "Advanced", "Expert", "Master", "Unspecified"];
const model = buildTerrainModel(
  [
    ...LEVELS.map((level, index) => row("Small", level, 10 + index)),
    ...LEVELS.map((level, index) => row("Large", level, 20 + index)),
    row("Large", "Beginner", 5),
    row("Partial", "Advanced", 8),
    row("Partial", "Expert", 7),
    row("Partial", "Expert", null),
    row("Partial", "Something else", 6),
  ],
  label,
);

describe("capability depth model", () => {
  it("adds rows of one cell, ranks by people and puts unknown levels under Unspecified", () => {
    expect(model.rows).toEqual(["Large", "Small", "Partial"]);
    expect(model.values[0]).toEqual([25, 21, 22, 23, 24, 25]);
    expect(model.max).toBe(25);
    expect(model.hasMissing).toBe(true);
  });
  it("withholds a cell when any of its rows is withheld, instead of showing the rest as the total", () => {
    expect(model.values[2]).toEqual([null, null, 8, null, null, 6]);
  });
  it("gives no share over a row or column with an unknown cell", () => {
    const partial = terrainCellStats(model, { row: 2, column: 2 });
    expect(partial).toMatchObject({ value: 8, shareOfCapability: null, rank: 11 });
    expect(partial.shareOfLevel).toBeCloseTo((8 / 42) * 100);
    const hidden = terrainCellStats(model, { row: 2, column: 0 });
    expect(hidden).toMatchObject({ value: null, rank: null, vsLevelAverage: null });
    expect(terrainCellStats(model, { row: 0, column: 0 }).shareOfCapability).toBeCloseTo(
      (25 / 140) * 100,
    );
  });
  it("takes level shares and ranks over every capability, also those it does not list", () => {
    const many = (last: number | null) =>
      buildTerrainModel(
        Array.from({ length: 14 }, (_, index) =>
          row(`Skill ${index}`, "Expert", index === 13 ? last : 100 - index),
        ),
        label,
      );
    const stats = terrainCellStats(many(10), { row: 0, column: 3 });
    const whole = Array.from({ length: 13 }, (_, index) => 100 - index).reduce((a, b) => a + b, 10);
    expect(many(10).rows).toHaveLength(12);
    expect(stats.shareOfLevel).toBeCloseTo((100 / whole) * 100);
    expect(stats).toMatchObject({ rank: 1, rankCount: 14 });
    expect(stats.vsLevelAverage).toBeCloseTo(100 - whole / 14);
    expect(terrainCellStats(many(null), { row: 0, column: 3 }).shareOfLevel).toBeNull();
  });
  it("keeps Unspecified out of ranks and averages", () => {
    expect(terrainCellStats(model, { row: 0, column: 5 })).toMatchObject({
      isUnspecified: true,
      rank: null,
      vsCapabilityAverage: null,
    });
  });
  it("tiers by share of the largest cell", () => {
    expect([0, 1, 13, 25].map((value) => terrainTier(value, 25))).toEqual([0, 1, 3, 5]);
  });
  it("moves with the keyboard and stops at the edges", () => {
    expect(stepSelection(model, null, "ArrowDown")).toEqual({ row: 0, column: 0 });
    expect(stepSelection(model, { row: 0, column: 0 }, "ArrowUp")).toEqual({ row: 0, column: 0 });
    expect(stepSelection(model, { row: 1, column: 2 }, "End")).toEqual({ row: 1, column: 5 });
    expect(stepSelection(buildTerrainModel([], label), null, "Home")).toBeNull();
    expect([isTerrainStepKey("Home"), isTerrainStepKey("a")]).toEqual([true, false]);
  });
});
