import { buildScopedMarketData, type MarketModule } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import type { BettyScope } from "@/lib/betty/scope";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  return {
    isPending: false,
    isError: false,
    data: buildScopedMarketData(
      marketFixtureRows("market", scope.country),
      scope.country,
      moduleId,
    ),
  };
}
