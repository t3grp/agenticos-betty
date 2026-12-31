import { expect, it, vi } from "vitest";
import { emptyMarket } from "./market";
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
/** DDSS demand comes from the server projection, not a table read; it has no rows here. */
vi.mock("@/lib/tables-api", async (original) => ({
  ...(await original<typeof import("@/lib/tables-api")>()),
  readBettyDdssMarket: vi.fn(async () => ({ rows: [] })),
}));
vi.mock("./tables-source", async (original) => {
  const { PeopleDisclosureError, isReleasedBettyTable } = await import("./people-disclosure");
  return {
    ...(await original<typeof import("./tables-source")>()),
    readBettyRows: vi.fn(
      async (
        table: string,
        {
          skip = 0,
          limit,
          filters = [],
        }: {
          skip?: number;
          limit: number;
          filters?: { column: string; op: string; value?: unknown }[];
        },
      ) => {
        if (!isReleasedBettyTable(table)) throw new PeopleDisclosureError(table);
        if (table !== "agg_planning_native") return [];
        const rows = planningFixtureRows().filter((row) =>
          filters.every((filter) =>
            filter.op === "in"
              ? (filter.value as string[]).includes(String(row[filter.column]))
              : row[filter.column] === filter.value,
          ),
        );
        return rows.slice(skip, skip + limit);
      },
    ),
  };
});

it("opens Scenario with the tables that are released and leaves the withheld ones empty", async () => {
  const data = await fetchBettyPlanning("scenario", { country: "SG", sector: "all" });
  expect(Object.values(data.slices).some((rows) => rows.length > 0)).toBe(true);
  expect(data.skills).toEqual(emptyReadiness());
  expect(data.demand).toEqual(emptyMarket());
  expect(vi.mocked(readBettyRows).mock.calls.map(([table]) => table)).not.toContain(
    "agg_sg_landscape_career",
  );
});
