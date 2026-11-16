"use client";

import { useQuery } from "@tanstack/react-query";

import { fetchBettyLandscapeFromTables } from "@/lib/betty/tables-source";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

export function useBettyLandscape(scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.landscape(scope.country, scope.sector),
    queryFn: () => fetchBettyLandscapeFromTables(scope),
    staleTime: 60_000,
  });
}
