import { buildInternalData } from "@/lib/betty/internal";

import { internalRows } from "./fixtures";

export function useBettyInternal(_enabled: boolean) {
  return {
    isPending: false,
    isError: false,
    data: buildInternalData(internalRows),
  };
}
