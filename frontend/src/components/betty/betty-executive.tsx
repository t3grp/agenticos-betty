"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useBettyLandscape } from "@/hooks/use-betty-landscape";
import { useOrganizations } from "@/hooks/use-organizations";
import { parseBettyScope } from "@/lib/betty/scope";

import { BettyExecutiveAiFirst } from "./betty-executive-ai-first";
import { BettyExecutiveMaturity } from "./betty-executive-maturity";
import { BettyExecutiveSummary } from "./betty-executive-summary";
import { BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

const TABS = ["summary", "maturity", "ai-first"] as const;
/** The Executive views, as betty-next's `ExecutiveView`: the route picks the default, `?tab=` overrides it. */
export type ExecTab = (typeof TABS)[number];

/** Betty Executive: the summary, AI maturity and AI-first views under one tab strip. */
export function BettyExecutive({ initialTab = "summary" }: { initialTab?: ExecTab }) {
  const t = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const { activeOrg } = useOrganizations();
  // Read on every tab: the page header reports the state of this query.
  useBettyLandscape({ country: scope.country, sector: "all" });
  const urlTab = search.get("tab");
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const candidate = selectedTab ?? urlTab;
  const activeTab = TABS.find((tab) => tab === candidate) ?? initialTab;

  function setActiveTab(tab: ExecTab) {
    setSelectedTab(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }

  if (activeOrg?.is_personal) {
    return (
      <p role="alert" className="text-sm text-[var(--betty-text-muted)]">
        {t("access.personalWorkspace")}
      </p>
    );
  }

  const tabs = (
    <BettyTabs
      label={t("executive.tabs.ariaLabel")}
      tabs={[
        { id: "summary", label: t("shell.nav.exec") },
        { id: "maturity", label: t("executive.tabs.maturity") },
        { id: "ai-first", label: t("executive.tabs.aiFirst") },
      ]}
      value={activeTab}
      onChange={setActiveTab}
    />
  );

  if (activeTab === "summary") return <BettyExecutiveSummary scope={scope} tabs={tabs} />;
  // The AI aggregate has no sector split, so a sector scope is withheld, not shown as all sectors.
  if (scope.sector !== "all") {
    return (
      <section className="grid min-w-0 gap-4">
        {tabs}
        <div className="betty-panel">
          <BettyState kind="empty" title={t("executive.scopeUnavailable")} />
        </div>
      </section>
    );
  }
  return activeTab === "maturity" ? (
    <BettyExecutiveMaturity country={scope.country} tabs={tabs} />
  ) : (
    <BettyExecutiveAiFirst country={scope.country} tabs={tabs} />
  );
}
