import { buildScopedMarketData, type MarketModule } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import type { BettyScope } from "@/lib/betty/scope";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  const rows = [
    ...marketFixtureRows("ddss-sea", scope.country),
    ...marketFixtureRows("market", scope.country).filter((row) => row.slice_key === "competitorWatch"),
  ];
  return {
    isPending: false,
    isError: false,
    data: buildScopedMarketData(rows, scope.country, moduleId),
  };
}
