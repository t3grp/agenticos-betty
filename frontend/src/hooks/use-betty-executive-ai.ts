"use client";
import { useQuery } from "@tanstack/react-query";

import { fetchBettyExecutiveAi } from "@/lib/betty/executive-ai";
import { qk } from "@/lib/query-keys";

/** The AI Maturity and AI First reference data, one read for both tabs. */
export function useBettyExecutiveAi() {
  return useQuery({
    queryKey: qk.betty.executiveAi(),
    queryFn: fetchBettyExecutiveAi,
    staleTime: 60_000,
  });
}
