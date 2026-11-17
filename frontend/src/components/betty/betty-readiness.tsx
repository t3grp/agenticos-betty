"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { parseBettyScope } from "@/lib/betty/scope";
import { READINESS_PANELS, READINESS_TABS, type ReadinessTab } from "@/lib/betty/readiness-panels";
import { readinessNumber, type ReadinessRow } from "@/lib/betty/readiness";
import { BettyReadinessPanel } from "./betty-readiness-panel";
import { BettyReadinessPeers } from "./betty-readiness-peers";

/** A capability's totals repeat on proficiency rows; never sum those totals. */
function capabilities(rows: ReadinessRow[]): ReadinessRow[] {
  return Array.from(
    new Map(
      rows.map((row) => [
        row.values._pooled === true
          ? row.key
          : String(row.values.capability_key ?? row.values.skill_name),
        row,
      ]),
    ).values(),
  );
}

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
  const urlTab = search.get("tab");
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const candidate = selectedTab ?? urlTab;
  const active =
    READINESS_TABS.find((tab) => (tab === "demandSupply" ? "demand-supply" : tab) === candidate) ??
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
  const panels = READINESS_PANELS[active]
    .map((panel) => {
      const sourceRows = panel.outOfScope
        ? data.slices.dashboard_skills_readiness_rollup.filter(
            (row) => row.values.readiness_scope === "out_of_scope",
          )
        : panel.slice === "dashboard_skills_readiness_rollup"
          ? included
          : data.slices[panel.slice];
      const source = sourceRows.filter((row) =>
        panel.metrics.some((metric) => Object.hasOwn(row.values, metric.field)),
      );
      return { panel, rows: panel.capabilities ? capabilities(source) : source };
    })
    .filter(({ rows }) => rows.length > 0);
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
        {READINESS_TABS.map((tab) => (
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
        <article className="rounded-xl border border-[var(--betty-border)] p-5">
          <h2 className="font-semibold">{t("fdeTitle")}</h2>
          <p className="mt-2">{t("fdePlanned")}</p>
        </article>
      ) : panels.length ? (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          {active === "capability" && (
            <BettyReadinessPeers peers={data.peers} country={scope.country} />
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
