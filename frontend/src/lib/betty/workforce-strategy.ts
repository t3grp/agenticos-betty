/**
 * Where the retired workforce-strategy page goes. Summary and early insights now live in
 * insights-to-be-tested; every other tab lands in account vision (#122 slice 5).
 */
const INSIGHTS_TABS = new Set(["summary", "early-insights"]);

export function workforceStrategyTarget(tab: string | string[] | undefined): string {
  const value = Array.isArray(tab) ? tab[0] : tab;
  return value !== undefined && INSIGHTS_TABS.has(value)
    ? "/betty/insights-to-be-tested"
    : "/betty/account-vision";
}
