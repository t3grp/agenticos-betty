"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchOfficialStatistics } from "@/lib/betty/official-statistics";
import { qk } from "@/lib/query-keys";
import { useAuthStore, useOrgStore } from "@/stores";

export function useOfficialStatistics(country: string) {
  const org = useOrgStore((state) => state.activeOrgId);
  const user = useAuthStore((state) => state.user?.id ?? null);
  return useQuery({
    queryKey: qk.betty.officialStatistics(org, user, country),
    queryFn: () => fetchOfficialStatistics(country),
    enabled: Boolean(org && user),
    staleTime: 60_000,
    // An open page drops figures once the import expires.
    refetchInterval: 300_000,
  });
}
