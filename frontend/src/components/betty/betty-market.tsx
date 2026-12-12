"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyMarket } from "@/hooks/use-betty-market";
import { marketNumber, type MarketModule } from "@/lib/betty/market";
import { marketPanels, MARKET_TABS, DDSS_TABS } from "@/lib/betty/market-panels";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyDdssRoleFilters } from "./betty-ddss-role-filters";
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
    tabsOverride ??
    (moduleId === "clients" ? ["overview"] : moduleId === "ddss-sea" ? DDSS_TABS : MARKET_TABS);
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  const [roleStatus, setRoleStatus] = useState("all");
  const [rolePriority, setRolePriority] = useState("all");
  useEffect(() => {
    setRoleStatus("all");
    setRolePriority("all");
  }, [scope.country]);
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  const active = candidate && tabs.includes(candidate) ? candidate : (defaultTab ?? "overview");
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
    (panel) => active === "data-gallery" || panel.tabs.includes(active),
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
        <BettyDdssRoleFilters
          data={query.data}
          roleStatus={roleStatus}
          rolePriority={rolePriority}
          onRoleStatusChange={setRoleStatus}
          onRolePriorityChange={setRolePriority}
        />
      )}
      {Object.values(query.data.slices).every((rows) => rows.length === 0) && (
        <p role="status">{t("empty")}</p>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {panels.map((panel) => {
          const rows = (query.data.slices[panel.slice] ?? []).filter(
            (row) => {
              if (panel.filter && row.values[panel.filter.field] !== panel.filter.value) return false;
              if (moduleId !== "ddss-sea") return true;
              if (
                roleStatus !== "all" &&
                panel.labels.includes("role_status") &&
                row.values.role_status !== roleStatus
              )
                return false;
              if (
                rolePriority !== "all" &&
                panel.labels.includes("priority") &&
                row.values.priority !== rolePriority
              )
                return false;
              return true;
            },
          );
          const marketPanel = <BettyMarketPanel panel={panel} rows={rows} />;
          if (moduleId !== "ddss-sea" || panel.slice !== "competitorWatch")
            return <BettyMarketPanel key={panel.id} panel={panel} rows={rows} />;
          return (
            <div key={panel.id} className="min-w-0 space-y-2">
              <p className="text-xs text-[var(--betty-text-muted)]">
                {query.data.competitorSnapshot
                  ? t("competitorSnapshot", { date: query.data.competitorSnapshot })
                  : t("competitorSnapshotUnavailable")}
              </p>
              {marketPanel}
            </div>
          );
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
