import { expect, it, vi } from "vitest";
import { planningFixtureRows } from "./planning-fixtures";
import { fetchBettyPlanning } from "./planning";
import { emptyReadiness } from "./readiness";
import { readBettyRows } from "./tables-source";

/** The state after someone releases the planning table and nothing else. */
vi.mock("./people-disclosure", async (original) => {
  const actual = await original<typeof import("./people-disclosure")>();
  return {
    ...actual,
    isReleasedBettyTable: (table: string) =>
      table === "agg_planning_native" || actual.isReleasedBettyTable(table),
  };
});
vi.mock("./tables-source", async (original) => {
  const { PeopleDisclosureError, isReleasedBettyTable } = await import("./people-disclosure");
  return {
    ...(await original<typeof import("./tables-source")>()),
    readBettyRows: vi.fn(async (table: string, { skip }: { skip?: number }) => {
      if (!isReleasedBettyTable(table)) throw new PeopleDisclosureError(table);
      return table === "agg_planning_native" && !skip ? planningFixtureRows() : [];
    }),
  };
});

it("opens Scenario with the tables that are released and leaves the withheld ones empty", async () => {
  const data = await fetchBettyPlanning("scenario", { country: "SG", sector: "all" });
  expect(Object.values(data.slices).some((rows) => rows.length > 0)).toBe(true);
  expect(data.skills).toEqual(emptyReadiness());
  expect(vi.mocked(readBettyRows).mock.calls.map(([table]) => table)).not.toContain(
    "agg_sg_landscape_career",
  );
});
