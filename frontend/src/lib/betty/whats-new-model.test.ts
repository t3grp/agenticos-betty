import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";

import ids from "./whats-new-ids.json";
import recent from "./whats-new-recent.json";
import updates from "./whats-new.json";
import {
  DROPDOWN_UPDATE_COUNT,
  groupUpdatesByMonth,
  latestUpdates,
  parseUpdateDate,
  type WhatsNewUpdate,
} from "./whats-new-model";

const entry = (id: number, date: string): WhatsNewUpdate => ({ id, kind: "feature", date });
const idsOf = (list: readonly { id: number }[]) => list.map((item) => item.id);

describe("latestUpdates", () => {
  it("returns the newest updates first, with the higher id first on a tie", () => {
    const list = [entry(1, "2026-01-02"), entry(2, "2026-01-03"), entry(3, "2026-01-03")];
    expect(idsOf(latestUpdates(list, 2))).toEqual([3, 2]);
  });

  it("returns nothing for a negative count", () => {
    expect(latestUpdates([entry(1, "2026-01-01")], -1)).toEqual([]);
  });

  it("does not reorder the list it was given", () => {
    const list = [entry(1, "2026-01-01"), entry(2, "2026-01-02")];
    latestUpdates(list, 2);
    expect(idsOf(list)).toEqual([1, 2]);
  });
});

describe("parseUpdateDate", () => {
  it("reads a YYYY-MM-DD date as UTC midnight", () => {
    expect(parseUpdateDate("2026-11-16")?.toISOString()).toBe("2026-11-16T00:00:00.000Z");
  });

  it("rejects a date in another shape", () => {
    expect(parseUpdateDate("16-11-2026")).toBeNull();
  });

  it("rejects a date that names no real day", () => {
    expect(parseUpdateDate("2026-13-01")).toBeNull();
  });
});

describe("groupUpdatesByMonth", () => {
  it("groups by month, newest month first, newest update first within a month", () => {
    const months = groupUpdatesByMonth([
      entry(1, "2026-10-05"),
      entry(2, "2026-11-02"),
      entry(3, "2026-11-16"),
      entry(4, "2026-11-02"),
    ]);
    expect(months.map((month) => month.key)).toEqual(["2026-11", "2026-10"]);
    expect(months.map((month) => idsOf(month.updates))).toEqual([[3, 4, 2], [1]]);
  });

  it("puts entries without a usable date last, ordered by id", () => {
    const months = groupUpdatesByMonth([
      entry(5, ""),
      entry(6, "2026-13-01"),
      entry(7, "2026-11-02"),
      entry(8, "soon"),
    ]);
    expect(months.map((month) => month.key)).toEqual(["2026-11", null]);
    expect(idsOf(months.at(-1)?.updates ?? [])).toEqual([8, 6, 5]);
  });

  it("adds no undated group when every entry has a date", () => {
    expect(groupUpdatesByMonth([entry(1, "2026-11-02")]).map((month) => month.key)).toEqual([
      "2026-11",
    ]);
  });

  it("returns no months for an empty list", () => {
    expect(groupUpdatesByMonth([])).toEqual([]);
  });
});

describe("whats-new data", () => {
  it("keeps the ids file in the order of whats-new.json", () => {
    expect(ids).toEqual(idsOf(updates));
  });

  it("holds as recent updates the newest entries the dropdown shows", () => {
    expect(recent).toEqual(latestUpdates(updates, DROPDOWN_UPDATE_COUNT));
  });

  it("gives every id a title and a body in messages/en.json", () => {
    const copy: Record<string, { title?: string; body?: string }> = en.betty.whatsNew.updates;
    for (const id of ids) {
      expect(copy[id]?.title, `title of ${id}`).toBeTruthy();
      expect(copy[id]?.body, `body of ${id}`).toBeTruthy();
    }
  });

  it("holds copy for no id outside the ids file", () => {
    const copy: Record<string, unknown> = en.betty.whatsNew.updates;
    expect(
      Object.keys(copy)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([...ids].sort((a, b) => a - b));
  });
});
