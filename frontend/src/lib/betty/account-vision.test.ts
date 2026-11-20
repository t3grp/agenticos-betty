import { describe, expect, it } from "vitest";
import { buildMarketData } from "./market";
import { marketFixtureRows } from "./market-fixtures";
import { emptyAction } from "./future-action";
import { planningFixtureData } from "./planning-fixtures";
import {
  buildAccountVision,
  emptyAccountVision,
  type AccountVisionSection,
} from "./account-vision";

const status = (sections: AccountVisionSection[]) =>
  Object.fromEntries(sections.map((section) => [section.id, section.status]));

describe("account vision composite", () => {
  it("marks every section pending with no module inputs", () => {
    expect(status(emptyAccountVision().sections)).toEqual({
      snapshot: "pending",
      whereWeWin: "pending",
      levers: "pending",
      scarcity: "pending",
      graduates: "pending",
      positioning: "pending",
      singapore: "pending",
    });
  });
  it("marks M4/M5 sections partial from this stream's data and leaves M1/M3/M7 pending", () => {
    const data = buildAccountVision({
      market: buildMarketData(marketFixtureRows("market"), "SG"),
      planning: planningFixtureData(),
      action: emptyAction(),
    });
    expect(status(data.sections)).toEqual({
      snapshot: "pending",
      whereWeWin: "partial",
      levers: "partial",
      scarcity: "pending",
      graduates: "pending",
      positioning: "partial",
      singapore: "pending",
    });
    expect(data.sections.find((section) => section.id === "levers")!.sources).toEqual(["M5"]);
    expect(data.sections.find((section) => section.id === "singapore")!.sources).toEqual([
      "M1",
      "M2",
      "M3",
      "M4",
      "M5",
      "M7",
    ]);
  });
  it("never reports a section present: no figure comparison has been done", () => {
    const data = buildAccountVision({
      market: buildMarketData(marketFixtureRows("market"), "SG"),
      planning: planningFixtureData(),
      action: { available: true, slices: { watchlist: [], interventions: [], pyramid: [] } },
    });
    expect(data.sections.every((section) => section.status !== "present")).toBe(true);
  });
});
