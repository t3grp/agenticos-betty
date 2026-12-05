"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchBettyReadinessExploration } from "@/lib/betty/readiness";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

/** Workbook exploration gallery for a country scope; [] hides the tab, as in the source. */
export function useBettyReadinessExploration(scope: BettyScope) {
  return useQuery({
    queryKey: [...qk.betty.readiness(scope.country, scope.sector), "exploration"],
    queryFn: () => fetchBettyReadinessExploration(scope),
    staleTime: 60_000,
  });
}
