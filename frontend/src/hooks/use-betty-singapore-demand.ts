"use client";
import { useQuery } from "@tanstack/react-query";

import { fetchSingaporeDemand } from "@/lib/betty/account-vision-singapore-demand";
import { qk } from "@/lib/query-keys";

/** The Singapore demand aggregate for the families table. */
export function useBettySingaporeDemand() {
  return useQuery({
    queryKey: qk.betty.accountVisionDemand(),
    queryFn: fetchSingaporeDemand,
    staleTime: 60_000,
  });
}
