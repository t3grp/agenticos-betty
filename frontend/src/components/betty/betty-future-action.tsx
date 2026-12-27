"use client";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyFutureAction } from "@/hooks/use-betty-future-action";
import {
  FUTURE_ACTION_PANELS,
  FUTURE_ACTION_TABS,
  type FutureActionModule,
} from "@/lib/betty/future-action";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyFutureActionPanel } from "./betty-future-action-panel";
import { BettyPageSkeleton, BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

/** Tabs whose body opens with a section label. */
const SECTIONS: Record<string, boolean> = {
  readiness: true,
  watchlist: true,
  owners: true,
  future: true,
};

export function BettyFutureAction({
  moduleId,
  headerExtra,
  children,
}: {
  moduleId: FutureActionModule;
  /** Dedicated views render gate notes / lens selectors under the header. */
  headerExtra?: ReactNode;
  /** Dedicated views render their own pipeline-status sections under the panels. */
  children?: ReactNode | ((activeTab: string) => ReactNode);
}) {
  const t = useTranslations("betty.futureAction");
  const shared = useTranslations("betty.planning");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyFutureAction(moduleId, scope);
  const tabs = FUTURE_ACTION_TABS[moduleId];
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  const active = candidate && tabs.includes(candidate) ? candidate : tabs[0]!;
  function select(tab: string) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (scope.sector !== "all") return <p role="status">{shared("scopeUnavailable")}</p>;
  if (query.isPending) return <BettyPageSkeleton label={t(`loading.${moduleId}`)} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState
          kind="error"
          title={t(`loadError.${moduleId}`)}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  const data = query.data;
  return (
    <section className="grid min-w-0 gap-4">
      <header>
        <h1 className="text-2xl font-semibold">{t(`titles.${moduleId}`)}</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--betty-text-muted)]">
          {t(`descriptions.${moduleId}`)}
        </p>
      </header>
      {headerExtra}
      <BettyTabs
        label={t(`tabsLabel.${moduleId}`)}
        tabs={tabs.map((id) => ({ id, label: t(`tabs.${id}`) }))}
        value={active}
        onChange={select}
      />
      <div role="tabpanel" aria-label={t(`tabs.${active}`)} className="grid min-w-0 gap-4">
        {SECTIONS[active] && <h2 className="betty-section-band">{t(`sections.${active}`)}</h2>}
        <div className={`grid min-w-0 gap-4 ${active === "readiness" ? "md:grid-cols-2" : ""}`}>
          {FUTURE_ACTION_PANELS[moduleId]
            .filter((panel) => panel.tab === active)
            .map((panel) => (
              <BettyFutureActionPanel
                key={panel.id}
                panel={panel}
                available={data.available}
                rows={panel.slice ? data.slices[panel.slice] : []}
              />
            ))}
        </div>
      </div>
      {typeof children === "function" ? children(active) : children}
    </section>
  );
}
