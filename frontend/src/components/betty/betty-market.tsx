"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyMarket } from "@/hooks/use-betty-market";
import type { MarketModule } from "@/lib/betty/market";
import { marketPanels, MARKET_TABS, DDSS_TABS } from "@/lib/betty/market-panels";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyMarketDepth } from "./betty-market-depth";
import { BettyMarketPanel } from "./betty-market-panel";

export function BettyMarket({
  moduleId,
  tabs: tabsOverride,
  defaultTab,
  showDepth,
  children,
}: {
  moduleId: MarketModule;
  /** Dedicated views pass their own tab order; the generic dispatch keeps the source tabs. */
  tabs?: readonly string[];
  defaultTab?: string;
  /** Market + pipeline render the depth status (present vs pending) under the panels. */
  showDepth?: boolean;
  /** Dedicated views render their own pending-state notes here. */
  children?: ReactNode;
}) {
  const t = useTranslations("betty.market");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyMarket(moduleId, scope);
  const tabs: readonly string[] =
    moduleId === "ddss-sea"
      ? DDSS_TABS
      : (tabsOverride ?? (moduleId === "clients" ? ["overview"] : MARKET_TABS));
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  const active =
    moduleId === "ddss-sea"
      ? "overview"
      : candidate && tabs.includes(candidate)
        ? candidate
        : (defaultTab ?? "overview");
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
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  const panels = marketPanels(moduleId).filter(
    (panel) =>
      moduleId === "ddss-sea"
        ? active === "overview" && panel.id === "totals"
        : active === "data-gallery" || panel.tabs.includes(active),
  );
  return (
    <section className="min-w-0 space-y-6">
      <header
        data-tour={
          moduleId === "pipeline" || moduleId === "clients" ? `betty-${moduleId}` : undefined
        }
      >
        <h1 className="text-2xl font-semibold">
          {t(
            moduleId === "ddss-sea"
              ? "ddssTitle"
              : moduleId === "pipeline"
                ? "pipelineTitle"
                : moduleId === "clients"
                  ? "clientsTitle"
                  : "marketTitle",
          )}
        </h1>
        {query.data.snapshot ? (
          <p className="mt-1 text-xs text-[var(--betty-text-muted)]">
            {t(moduleId === "ddss-sea" ? "ddssSnapshot" : "snapshot", {
              date: query.data.snapshot,
            })}
          </p>
        ) : moduleId === "ddss-sea" ? (
          <p className="mt-1 text-xs text-[var(--betty-text-muted)]">
            {t("ddssSnapshotUnavailable")}
          </p>
        ) : null}
      </header>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {tabs.map((tab) => (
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
      {moduleId === "ddss-sea" && (
        <p
          role="status"
          className="rounded-lg border border-[var(--betty-border)] p-4 text-sm text-[var(--betty-text-muted)]"
        >
          {t("ddssBreakdownsDeferred")}
        </p>
      )}
      {Object.values(query.data.slices).every((rows) => rows.length === 0) && (
        <p role="status">{t("empty")}</p>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {panels.map((panel) => {
          const visiblePanel =
            moduleId === "ddss-sea" && panel.id === "totals"
              ? {
                  ...panel,
                  metrics: panel.metrics.filter((metric) => metric.field === "demand_roles"),
                }
              : panel;
          const rows = (query.data.slices[panel.slice] ?? []).filter(
            (row) => {
              if (panel.filter && row.values[panel.filter.field] !== panel.filter.value) return false;
              if (moduleId !== "ddss-sea") return true;
              return true;
            },
          );
          return <BettyMarketPanel key={panel.id} panel={visiblePanel} rows={rows} />;
        })}
      </div>
      {showDepth && <BettyMarketDepth data={query.data} />}
      {children}
      <p className="text-xs text-[var(--betty-text-muted)]">
        {t(
          moduleId === "clients"
            ? "clientsExcluded"
            : moduleId === "ddss-sea"
              ? "ddssExcluded"
              : "excluded",
        )}
      </p>
    </section>
  );
}
