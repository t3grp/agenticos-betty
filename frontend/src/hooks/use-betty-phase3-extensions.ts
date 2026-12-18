"use client";
import { useQuery } from "@tanstack/react-query";
import {
  fetchBettyPhase3Extension,
  fetchBettyPhase3Status,
  type Phase3ExtensionFeatureId,
} from "@/lib/betty/phase3-extensions";
import { qk } from "@/lib/query-keys";

/**
 * Betty Phase 3 remaining features. Status first: it answers while the
 * synthetic API is default-off, so a disabled backend renders the
 * unavailable state without firing twelve doomed feature requests.
 * Feature data is fetched lazily, only for the tab on screen.
 */
export function useBettyPhase3Status() {
  return useQuery({
    queryKey: qk.betty.phase3Status(),
    queryFn: fetchBettyPhase3Status,
    staleTime: 60_000,
    retry: false,
  });
}

export function useBettyPhase3Extension(id: Phase3ExtensionFeatureId, enabled: boolean) {
  return useQuery({
    queryKey: qk.betty.phase3Extension(id),
    queryFn: () => fetchBettyPhase3Extension(id),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}
