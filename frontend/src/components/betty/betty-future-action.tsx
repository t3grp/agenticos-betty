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
  const active = candidate && tabs.includes(candidate) ? candidate : tabs[0];
  function select(tab: string) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (scope.sector !== "all") return <p role="status">{shared("scopeUnavailable")}</p>;
  if (query.isPending) return <p role="status">{t(`loading.${moduleId}`)}</p>;
  if (query.isError) return <p role="alert">{t(`loadError.${moduleId}`)}</p>;
  const data = query.data;
  return (
    <section className="min-w-0 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t(`titles.${moduleId}`)}</h1>
        <p className="mt-1 text-sm text-[var(--betty-text-muted)]">
          {t(`descriptions.${moduleId}`)}
        </p>
      </header>
      {headerExtra}
      <div
        role="group"
        aria-label={t(`tabsLabel.${moduleId}`)}
        className="flex gap-2 overflow-x-auto pb-2"
      >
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
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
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
      {typeof children === "function" ? children(active) : children}
    </section>
  );
}
