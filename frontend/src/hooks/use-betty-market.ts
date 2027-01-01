"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchBettyMarket, type MarketModule } from "@/lib/betty/market";
import type { BettyScope } from "@/lib/betty/scope";
import { readJobAds, readJobSources } from "@/lib/tables-api";
import { useAuthStore, useOrgStore } from "@/stores";
import { qk } from "@/lib/query-keys";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  const org = useOrgStore((state) => state.activeOrgId);
  const user = useAuthStore((state) => state.user?.id ?? null);
  const snapshot = useQuery({
    queryKey: qk.betty.market(moduleId, scope.country, scope.sector),
    queryFn: () => fetchBettyMarket(moduleId, scope),
    staleTime: 60_000,
  });
  const enabled =
    moduleId === "market" &&
    scope.sector === "all" &&
    ["SG", "TH"].includes(scope.country) &&
    Boolean(org && user && snapshot.isSuccess);
  const feed = useQuery({
    queryKey: qk.betty.jobSources(org, user, scope.country),
    queryFn: ({ signal }) => readJobSources(scope.country, org!, signal),
    enabled,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
    // A result withdrawn at the source leaves an open page within five minutes.
    refetchInterval: 300_000,
    refetchOnWindowFocus: "always",
  });
  const adsEnabled = enabled && scope.country === "SG";
  const ads = useQuery({
    queryKey: qk.betty.jobAds(org, user),
    queryFn: ({ signal }) => readJobAds(org!, signal),
    enabled: adsEnabled,
    gcTime: 0,
    retry: false,
    // An open page drops figures once they expire or the count is switched off.
    refetchInterval: 300_000,
  });
  if (!enabled || !snapshot.isSuccess) return snapshot;
  const jobSources = feed.isError
    ? ("unavailable" as const)
    : feed.isPending
      ? ("loading" as const)
      : feed.data;
  const jobAds = !adsEnabled ? undefined : ads.isError ? ("unavailable" as const) : ads.data;
  return { ...snapshot, data: { ...snapshot.data, jobSources, jobAds } };
}
