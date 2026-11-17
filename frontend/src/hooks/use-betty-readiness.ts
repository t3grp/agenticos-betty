"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchBettyReadiness } from "@/lib/betty/readiness";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

export function useBettyReadiness(scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.readiness(scope.country, scope.sector),
    queryFn: () => fetchBettyReadiness(scope),
    staleTime: 60_000,
  });
}
