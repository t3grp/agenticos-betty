"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchLandscapeSnapshots } from "@/lib/betty/landscape-supplements";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

/** Role-family mapping snapshots for the pyramid overlay's week-on-week change. */
export function useBettyLandscapeSnapshots(scope: BettyScope) {
  return useQuery({
    queryKey: [...qk.betty.landscape(scope.country, scope.sector), "mapping-snapshots"],
    queryFn: () => fetchLandscapeSnapshots(scope.country),
    staleTime: 60_000,
  });
}
