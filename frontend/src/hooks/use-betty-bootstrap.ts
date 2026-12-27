"use client";

import { useQuery } from "@tanstack/react-query";

import { qk } from "@/lib/query-keys";
import { fetchBettyBootstrap } from "@/lib/betty/api";
import type { BettyScope } from "@/lib/betty/scope";

/** Betty's bootstrap (scope, insights) for one country and sector. */
export function useBettyBootstrap(scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.bootstrap(scope.country, scope.sector),
    queryFn: () => fetchBettyBootstrap(scope),
    staleTime: 60_000,
  });
}
