import { fixtureBootstrap, fixtureProfile } from "./fixtures";
import { fetchBettyBootstrapFromTables } from "./tables-source";
import type { BettyBootstrapResponse, BettyProfileResponse } from "./types";
import type { BettyScope } from "./scope";

/**
 * Where Betty's dashboard data comes from.
 *
 * "fixture" (default): synthetic data from ./fixtures.ts. The page says so.
 * "tables": the Betty dashboard tables in AgenticOS Tables (./tables-source.ts).
 *
 * Read at build time, so set NEXT_PUBLIC_BETTY_DATA_SOURCE=tables in the environment
 * the image is built with, once the tables are imported.
 */
export const BETTY_DATA_SOURCE: "fixture" | "tables" =
  process.env.NEXT_PUBLIC_BETTY_DATA_SOURCE === "tables" ? "tables" : "fixture";

export async function fetchBettyBootstrap(scope: BettyScope): Promise<BettyBootstrapResponse> {
  if (BETTY_DATA_SOURCE === "fixture") {
    return fixtureBootstrap(scope.country, scope.sector);
  }
  return fetchBettyBootstrapFromTables(scope);
}

/**
 * The saved Executive (m1) layout. The default layout is used in both sources:
 * dashboard_profiles rows are keyed by the saved user's actor id, which is not
 * mapped to a Tables user yet, so reading a saved layout would show someone else's.
 */
export async function fetchBettyProfile(): Promise<BettyProfileResponse> {
  return fixtureProfile();
}
