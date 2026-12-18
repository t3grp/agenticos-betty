"use client";
import { useQuery } from "@tanstack/react-query";
import { fetchBettyPhase3 } from "@/lib/betty/phase3";
import { qk } from "@/lib/query-keys";

/**
 * Betty Phase 3 (talent spine and friends). Not scoped by country/sector:
 * the spine is keyed by RP × skill × month, so the header scope filters
 * are hidden for this module (see betty-header.tsx).
 */
export function useBettyPhase3() {
  return useQuery({
    queryKey: qk.betty.phase3(),
    queryFn: fetchBettyPhase3,
    staleTime: 60_000,
  });
}
