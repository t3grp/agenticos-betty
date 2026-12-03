"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchBettyReadinessPillars } from "@/lib/betty/readiness";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

/** Pillar rule actions (Train / Hire / Borrow-Rent / At risk) for a country scope. */
export function useBettyReadinessPillars(scope: BettyScope) {
  return useQuery({
    queryKey: [...qk.betty.readiness(scope.country, scope.sector), "pillars"],
    queryFn: () => fetchBettyReadinessPillars(scope),
    staleTime: 60_000,
  });
}
