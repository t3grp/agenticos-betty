import { buildSynthesisData } from "@/lib/betty/synthesis";
import type { BettyCountryCode } from "@/lib/betty/types";

import { synthesisRows } from "./fixtures";

export function useBettySynthesis(country: BettyCountryCode) {
  return {
    isPending: false,
    isError: false,
    data: buildSynthesisData(synthesisRows, country),
  };
}
