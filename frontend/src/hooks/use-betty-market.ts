"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchBettyMarket, type MarketModule } from "@/lib/betty/market";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.market(moduleId, scope.country, scope.sector),
    queryFn: () => fetchBettyMarket(moduleId, scope),
    staleTime: 60_000,
  });
}
