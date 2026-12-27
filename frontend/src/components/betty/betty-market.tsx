"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyMarket } from "@/hooks/use-betty-market";
import type { MarketModule } from "@/lib/betty/market";
import { DDSS_PANELS, DDSS_TABS, MARKET_TABS, OVERVIEW_SLICES } from "@/lib/betty/market-panels";
import { isReleasedBettySlice } from "@/lib/betty/people-disclosure";
import { parseBettyScope } from "@/lib/betty/scope";
import { MarketEmpty } from "./betty-market-empty";
import { MarketPage } from "./betty-market-page";
import { BettyMarketPanel } from "./betty-market-panel";
import { BettyPageSkeleton, BettyState } from "./betty-state";

const DEFAULT_TAB = OVERVIEW_SLICES.some((slice) =>
  isReleasedBettySlice("agg_market_native", slice),
)
  ? "overview"
  : "postings";

export function BettyMarket({
  moduleId,
  children,
}: {
  moduleId: MarketModule;
  /** Dedicated views render their own notes here. */
  children?: ReactNode;
}) {
  const t = useTranslations("betty.market");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyMarket(moduleId, scope);
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  useEffect(() => {
    if (moduleId !== "ddss-sea" || urlTab === null || urlTab === "overview") return;
    const params = new URLSearchParams(search.toString());
    params.set("tab", "overview");
    window.history.replaceState(null, "", "?" + params.toString() + window.location.hash);
  }, [moduleId, search, urlTab]);
  function select(tab: string) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>
    );
  if (scope.sector !== "all") return <MarketEmpty title={t("scopeUnavailable")} />;
  if (moduleId !== "ddss-sea")
    return (
      <MarketPage
        data={query.data}
        country={scope.country}
        tab={MARKET_TABS.find((tab) => tab === candidate) ?? DEFAULT_TAB}
        onTab={select}
        tour={moduleId === "market" ? undefined : `betty-${moduleId}`}
      />
    );
  const active = DDSS_TABS.find((tab) => tab === candidate) ?? "overview";
  return (
    <section className="min-w-0 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("ddssTitle")}</h1>
        {query.data.snapshot && (
          <p className="mt-1 text-xs text-[var(--betty-text-muted)]">
            {t("ddssSnapshot", { date: query.data.snapshot })}
          </p>
        ) : (
          <p className="mt-1 text-xs text-[var(--betty-text-muted)]">
            {t("ddssSnapshotUnavailable")}
          </p>
        )}
      </header>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {DDSS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={active === tab}
            onClick={() => select(tab)}
            className={`shrink-0 rounded-lg border border-[var(--betty-border)] px-4 py-2 text-sm ${active === tab ? "bg-[var(--betty-accent-100)] text-[var(--betty-accent-900)]" : ""}`}
          >
            {t(`tabs.${tab}`)}
          </button>
        ))}
      </div>
      {Object.values(query.data.slices).every((rows) => rows.length === 0) && (
        <p role="status">{t("empty")}</p>
      )}
      <p
        role="status"
        className="rounded-lg border border-[var(--betty-border)] p-4 text-sm text-[var(--betty-text-muted)]"
      >
        {t("ddssBreakdownsDeferred")}
      </p>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {DDSS_PANELS.filter(
          (panel) => panel.id === "totals" && panel.tabs.includes(active),
        ).map((panel) => (
          <BettyMarketPanel
            key={panel.id}
            panel={{
              ...panel,
              metrics: panel.metrics.filter((metric) => metric.field === "demand_roles"),
            }}
            withheld={
              panel.imported !== false && !isReleasedBettySlice("agg_ddss_native", panel.slice)
            }
            rows={query.data.slices[panel.slice] ?? []}
          />
        ))}
      </div>
      {children}
      <p className="text-xs text-[var(--betty-text-muted)]">{t("ddssExcluded")}</p>
    </section>
  );
}
