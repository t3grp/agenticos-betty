import { bettyScopeQuery, parseBettyScope } from "./scope";

/**
 * Where the retired workforce-strategy page goes. Summary and early insights now live in
 * insights-to-be-tested; every other tab lands in account vision (#122 slice 5).
 */
const INSIGHTS_TABS = new Set(["summary", "early-insights"]);

export function workforceStrategyTarget(tab: string | string[] | undefined): string {
  const value = Array.isArray(tab) ? tab[0] : tab;
  return value !== undefined && INSIGHTS_TABS.has(value)
    ? "/apps/betty/insights-to-be-tested"
    : "/apps/betty/account-vision";
}

type RedirectInput = {
  tab?: string | string[];
  country?: string | string[];
  sector?: string | string[];
};

/**
 * The address the retired page forwards to, with the Betty scope (country and sector)
 * carried over so the view keeps its filters. A missing scope takes the defaults, as
 * every other Betty link does.
 */
export function workforceStrategyRedirect(input: RedirectInput): string {
  const values: Record<string, string | string[] | undefined> = {
    country: input.country,
    sector: input.sector,
  };
  const scope = parseBettyScope({
    get: (name) => {
      const value = values[name];
      return (Array.isArray(value) ? value[0] : value) ?? null;
    },
  });
  return `${workforceStrategyTarget(input.tab)}?${bettyScopeQuery(scope)}`;
}
