"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchLandscapeMixRollups } from "@/lib/betty/landscape-tables";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

/** Live service-line / worker-type / industry-cluster rollups (country scope only). */
export function useBettyLandscapeRollups(scope: BettyScope) {
  return useQuery({
    queryKey: [...qk.betty.landscape(scope.country, scope.sector), "mix-rollups"],
    queryFn: () => fetchLandscapeMixRollups(scope),
    staleTime: 60_000,
  });
}
