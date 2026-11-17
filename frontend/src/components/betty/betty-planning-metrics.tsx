"use client";
import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { BettyPlanningPanel } from "./betty-planning-panel";

/** The frozen default reads a bundled workbook cube, absent from imported Tables. */
export function BettyPlanningMetrics({ children }: { children: ReactNode }) {
  const t = useTranslations("betty.planning");
  const [tab, setTab] = useState("overview");
  const panels =
    tab === "overview"
      ? ["trajectory", "careerMix", "periodJoiners", "careerAttrition"]
      : tab === "period"
        ? ["periodDetail"]
        : tab === "career"
          ? ["careerDetail"]
          : ["fiscalSummary"];
  return (
    <section className="min-w-0 space-y-6">
      <h2 className="text-xl font-semibold">{t("metricsSummary")}</h2>
      <div className="flex gap-2 overflow-x-auto">
        {["overview", "period", "career", "metrics"].map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className="shrink-0 rounded-lg border border-[var(--betty-border)] px-4 py-2 text-sm"
          >
            {t(`metricsTabs.${id}`)}
          </button>
        ))}
      </div>
      <article className="rounded-xl border border-[var(--betty-border)] p-5">
        <h3 className="mb-3 font-semibold">{t("planningScope")}</h3>
        <p className="text-sm text-[var(--betty-text-muted)]">{t("metricsUnavailable")}</p>
      </article>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {panels.map((id) => (
          <BettyPlanningPanel
            key={id}
            panel={{ id, slice: "metrics", tabs: [], reason: "producer" }}
            rows={[]}
          />
        ))}
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">{t("previous")}</summary>
        <div className="mt-5">{children}</div>
      </details>
    </section>
  );
}
