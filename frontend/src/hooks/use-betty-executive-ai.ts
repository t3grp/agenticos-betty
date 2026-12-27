"use client";
import { useQuery } from "@tanstack/react-query";

import { fetchBettyExecutiveAi, type MaturityDimensionNames } from "@/lib/betty/executive-ai";
import { qk } from "@/lib/query-keys";

/** The AI Maturity and AI First reference data, one read for both tabs. */
export function useBettyExecutiveAi(names: MaturityDimensionNames, locale: string) {
  return useQuery({
    queryKey: qk.betty.executiveAi(locale),
    queryFn: () => fetchBettyExecutiveAi(names),
    staleTime: 60_000,
  });
}
