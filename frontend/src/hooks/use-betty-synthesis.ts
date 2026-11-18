"use client";
import { useQuery } from "@tanstack/react-query";

import { fetchBettySynthesis } from "@/lib/betty/synthesis";
import type { BettyCountryCode } from "@/lib/betty/types";
import { qk } from "@/lib/query-keys";

export function useBettySynthesis(country: BettyCountryCode) {
  return useQuery({
    queryKey: qk.betty.synthesis(country),
    queryFn: () => fetchBettySynthesis(country),
    staleTime: 60_000,
  });
}
