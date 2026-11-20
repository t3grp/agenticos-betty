"use client";
import { useBettyFutureAction } from "@/hooks/use-betty-future-action";
import { useBettyMarket } from "@/hooks/use-betty-market";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { buildAccountVision } from "@/lib/betty/account-vision";
import type { BettyScope } from "@/lib/betty/scope";

/**
 * Account Vision composes this stream's market + planning + action data.
 * M1/M2/M3/M7 inputs are not read here — their sections stay pending in
 * `buildAccountVision` until those loaders land (other streams / no loader).
 */
export function useBettyAccountVision(scope: BettyScope) {
  const market = useBettyMarket("market", scope);
  const planning = useBettyPlanning("scenario", scope);
  const action = useBettyFutureAction("action", scope);
  const isPending = market.isPending || planning.isPending || action.isPending;
  const isError = market.isError || planning.isError || action.isError;
  const data =
    market.data && planning.data && action.data
      ? buildAccountVision({ market: market.data, planning: planning.data, action: action.data })
      : null;
  return { data, isPending, isError };
}
