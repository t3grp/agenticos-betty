import { buildMarketData, buildScopedMarketData, type MarketModule } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import type { BettyScope } from "@/lib/betty/scope";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  const rows = marketFixtureRows("ddss-sea", scope.country).map((row) => ({
    ...row,
    snapshot_at: "2026-11-26T00:00:00Z",
  }));
  const competitorFixtureRows = marketFixtureRows("market", scope.country);
  const competitorRows = competitorFixtureRows.filter(
    (row) => row.slice_key === "competitorWatch",
  );
  // Synthetic retained competitor rows are cleared by the newer empty replacement marker.
  competitorRows.push({
    ...competitorFixtureRows.find((row) => row.scope_marker === true)!,
    snapshot_at: "2026-11-17T00:00:00Z",
  });
  const data = buildScopedMarketData(rows, scope.country, moduleId);
  if (moduleId === "ddss-sea") {
    const competitorData = buildMarketData(competitorRows, scope.country);
    data.competitorSnapshot = competitorData.snapshot;
    data.slices.competitorWatch = competitorData.slices.competitorWatch ?? [];
  }
  return {
    isPending: false,
    isError: false,
    data,
  };
}
