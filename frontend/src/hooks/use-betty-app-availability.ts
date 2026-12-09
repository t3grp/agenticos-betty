"use client";

import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

interface BettyAppAvailability {
  available: boolean;
}

/** Whether the server confirms the active organization can open the built-in Betty page. */
export function useBettyAppAvailability(activeOrgId: string | null) {
  return useQuery({
    queryKey: qk.betty.appAvailability(activeOrgId),
    queryFn: () =>
      apiClient.get<BettyAppAvailability>("/betty-app-availability", {
        headers: { "X-Organization-Id": activeOrgId ?? "" },
      }),
    enabled: Boolean(activeOrgId),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
}
