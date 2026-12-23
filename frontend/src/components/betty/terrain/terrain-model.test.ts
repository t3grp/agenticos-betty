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
