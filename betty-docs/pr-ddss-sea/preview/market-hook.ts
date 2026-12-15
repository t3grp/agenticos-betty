import { buildScopedMarketData, type MarketModule } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import type { BettyScope } from "@/lib/betty/scope";

export function useBettyMarket(moduleId: MarketModule, scope: BettyScope) {
  const rows = marketFixtureRows("ddss-sea", scope.country)
    .filter((row) => row.scope_marker === true || row.slice_key === "totals")
    .map((row) => {
      if (row.slice_key !== "totals") return { ...row, snapshot_at: "2026-11-26T00:00:00Z" };
      const payload = JSON.parse(String(row.payload)) as Record<string, unknown>;
      return {
        ...row,
        snapshot_at: "2026-11-26T00:00:00Z",
        payload: JSON.stringify({
          demand_roles: payload.demand_roles,
          _withheld_fields: ["overdue_roles", "critical_roles", "high_roles", "mean_aging_days"],
        }),
      };
    });
  const data = buildScopedMarketData(rows, scope.country, moduleId);
  return {
    isPending: false,
    isError: false,
    data,
  };
}
