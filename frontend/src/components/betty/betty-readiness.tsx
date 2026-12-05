"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { useBettyReadinessExploration } from "@/hooks/use-betty-readiness-exploration";
import { useBettyReadinessPillars } from "@/hooks/use-betty-readiness-pillars";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  READINESS_TABS,
  capabilities,
  selectReadinessTabPanels,
  type ReadinessTab,
} from "@/lib/betty/readiness-panels";
import { readinessNumber } from "@/lib/betty/readiness";
import { BettyReadinessPanel } from "./betty-readiness-panel";
import { BettyReadinessPeers } from "./betty-readiness-peers";
import {
  BettyReadinessExploration,
  BettyReadinessFde,
  BettyReadinessPillars,
} from "./betty-readiness-supplements";

export function BettyReadiness({
  moduleId,
}: {
  moduleId: "readiness" | "skills-gap" | "reskilling";
}) {
  const t = useTranslations("betty.readiness");
  const modules = useTranslations("betty.modules");
  const labels = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyReadiness(scope);
  // Supplementary reads fail soft only when their tables are not imported
  // yet (the fetchers return null / [] for a missing table and throw for
  // anything else): a failed read renders the load-error state, and the
  // panels render as pending rather than failing the whole module.
  const pillarsQuery = useBettyReadinessPillars(scope);
  const explorationQuery = useBettyReadinessExploration(scope);
  const urlTab = search.get("tab");
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const candidate = selectedTab ?? urlTab;
  // The source offers the exploration tab only when it has rows; a failed
  // read keeps the tab offered so the error is visible instead of silent.
  const tabs = READINESS_TABS.filter(
    (tab) =>
      tab !== "exploration" ||
      explorationQuery.isPending ||
      explorationQuery.isError ||
      (explorationQuery.data?.length ?? 0) > 0,
  );
  const active =
    tabs.find((tab) => (tab === "demandSupply" ? "demand-supply" : tab) === candidate) ??
    "capability";
  function setActive(tab: ReadinessTab) {
    const slug = tab === "demandSupply" ? "demand-supply" : tab;
    setSelectedTab(slug);
    const params = new URLSearchParams(search.toString());
    params.set("tab", slug);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  const data = query.data;
  const included = data.slices.dashboard_skills_readiness_rollup.filter(
    (row) => row.values.readiness_scope !== "out_of_scope",
  );
  const unique = capabilities(included);
  const measured = unique.filter(
    (row) =>
      readinessNumber(row, "readiness_score") !== null &&
      readinessNumber(row, "target_readiness_score") !== null,
  );
  const belowTarget = measured.filter(
    (row) =>
      readinessNumber(row, "readiness_score")! < readinessNumber(row, "target_readiness_score")!,
  ).length;
  const panels = selectReadinessTabPanels(data, active);
  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{modules(`${moduleId}.title`)}</h1>
        <p className="mt-2 text-[var(--betty-text-muted)]">
          {measured.length
            ? t("verdict", {
                measured: measured.length,
                belowTarget,
                country: labels(`countries.${scope.country}`),
              })
            : t("noVerdict", { country: labels(`countries.${scope.country}`) })}
        </p>
      </header>
      <nav className="flex flex-wrap gap-2" aria-label={t("sections")}>
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={active === tab}
            onClick={() => setActive(tab)}
            className={`rounded-lg border px-4 py-2 text-sm ${active === tab ? "border-[var(--betty-accent-600)] bg-[var(--betty-surface)] font-semibold" : "border-[var(--betty-border)]"}`}
          >
            {t(`tabs.${tab}`)}
          </button>
        ))}
      </nav>
      {active === "fde" ? (
        <BettyReadinessFde />
      ) : active === "exploration" ? (
        <BettyReadinessExploration
          groups={explorationQuery.data ?? []}
          isError={explorationQuery.isError}
        />
      ) : panels.length ? (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          {active === "capability" && (
            <BettyReadinessPeers peers={data.peers} country={scope.country} />
          )}
          {active === "capability" && !pillarsQuery.isPending && (
            <BettyReadinessPillars
              pillars={pillarsQuery.data ?? null}
              isError={pillarsQuery.isError}
            />
          )}
          {panels.map(({ panel, rows }) => (
            <BettyReadinessPanel key={panel.id} panel={panel} rows={rows} />
          ))}
        </div>
      ) : (
        <p role="status">{t("unavailable")}</p>
      )}
    </section>
  );
}
