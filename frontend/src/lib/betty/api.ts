import { apiClient } from "@/lib/api-client";

import { fixtureBootstrap, fixtureProfile } from "./fixtures";
import type { BettyBootstrapResponse, BettyProfileResponse } from "./types";
import type { BettyScope } from "./scope";

/**
 * Where Betty's dashboard data comes from.
 *
 * "fixture" (default): synthetic data from ./fixtures.ts. The page says so.
 * "api": Lin's /betty/dashboard endpoints, via the same-origin API client.
 *
 * Read at build time, so set NEXT_PUBLIC_BETTY_DATA_SOURCE=api in the environment
 * the image is built with once those endpoints are deployed.
 */
export const BETTY_DATA_SOURCE: "fixture" | "api" =
  process.env.NEXT_PUBLIC_BETTY_DATA_SOURCE === "api" ? "api" : "fixture";

export async function fetchBettyBootstrap(scope: BettyScope): Promise<BettyBootstrapResponse> {
  if (BETTY_DATA_SOURCE === "fixture") {
    return fixtureBootstrap(scope.country, scope.sector);
  }
  return apiClient.get<BettyBootstrapResponse>("/betty/dashboard/bootstrap", {
    params: { country: scope.country, sector: scope.sector },
  });
}

/** The saved Executive (m1) layout for the signed-in user, or the default one. */
export async function fetchBettyProfile(): Promise<BettyProfileResponse> {
  if (BETTY_DATA_SOURCE === "fixture") {
    return fixtureProfile();
  }
  return apiClient.get<BettyProfileResponse>("/betty/dashboard/profiles", {
    params: { moduleId: "m1", profileName: "default" },
  });
}
