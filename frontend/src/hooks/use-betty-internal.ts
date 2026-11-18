"use client";
import { useQuery } from "@tanstack/react-query";

import { fetchBettyInternal } from "@/lib/betty/internal";
import { qk } from "@/lib/query-keys";

/** `enabled` is false outside the one country the view covers, so no read runs for an unsupported scope. */
export function useBettyInternal(enabled: boolean) {
  return useQuery({
    queryKey: qk.betty.internal(),
    queryFn: fetchBettyInternal,
    staleTime: 60_000,
    enabled,
  });
}
