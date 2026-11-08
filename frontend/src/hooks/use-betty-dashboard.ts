"use client";

import { useQuery } from "@tanstack/react-query";

import { qk } from "@/lib/query-keys";
import { BETTY_DATA_SOURCE, fetchBettyBootstrap, fetchBettyProfile } from "@/lib/betty/api";
import type { BettyScope } from "@/lib/betty/scope";

/** Betty's bootstrap (scope, insights) for one country and sector. */
export function useBettyBootstrap(scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.bootstrap(scope.country, scope.sector),
    queryFn: () => fetchBettyBootstrap(scope),
    staleTime: 60_000,
  });
}

/** The Executive layout profile. Not scoped by country or sector. */
export function useBettyExecutiveProfile() {
  return useQuery({
    queryKey: qk.betty.profile("m1"),
    queryFn: fetchBettyProfile,
    staleTime: 5 * 60_000,
  });
}

export { BETTY_DATA_SOURCE };
