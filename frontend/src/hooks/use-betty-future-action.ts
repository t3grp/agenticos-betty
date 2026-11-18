"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchBettyFutureAction, type FutureActionModule } from "@/lib/betty/future-action";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

export function useBettyFutureAction(moduleId: FutureActionModule, scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.futureAction(moduleId, scope.country, scope.sector),
    queryFn: () => fetchBettyFutureAction(moduleId, scope),
    staleTime: 60_000,
  });
}
