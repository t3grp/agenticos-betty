"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchBettyPlanning, type PlanningModule } from "@/lib/betty/planning";
import type { BettyScope } from "@/lib/betty/scope";
import { qk } from "@/lib/query-keys";

export function useBettyPlanning(moduleId: PlanningModule, scope: BettyScope) {
  return useQuery({
    queryKey: qk.betty.planning(moduleId, scope.country, scope.sector),
    queryFn: () => fetchBettyPlanning(moduleId, scope),
    staleTime: 60_000,
  });
}
