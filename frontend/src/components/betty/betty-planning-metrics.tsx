"use client";
import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { BettyMetrics } from "./betty-charts";
import { BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

const VIEWS = {
  overview: ["trajectory", "careerMix", "periodJoiners", "careerAttrition"],
  period: ["periodDetail"],
  career: ["careerDetail", "careerPyramid"],
  metrics: ["fiscalSummary"],
} as const;
type View = keyof typeof VIEWS;
const FIGURES = ["ending", "joiners", "attrition", "average"] as const;

/** The frozen default reads a bundled workbook cube, absent from imported Tables. */
export function BettyPlanningMetrics({ children }: { children: ReactNode }) {
  const t = useTranslations("betty.planning");
  const [view, setView] = useState<View>("overview");
  return (
    <section className="grid min-w-0 gap-4">
      <header>
        <h2 className="text-2xl font-semibold">{t("metricsSummary")}</h2>
      </header>
      <BettyMetrics
        items={FIGURES.map((key) => ({
          key,
          label: t(`metricsFigures.${key}`),
          value: t("missing"),
        }))}
      />
      <BettyTabs
        label={t("metricsViews")}
        tabs={(Object.keys(VIEWS) as View[]).map((id) => ({ id, label: t(`metricsTabs.${id}`) }))}
        value={view}
        onChange={setView}
      />
      <div role="tabpanel" aria-label={t(`metricsTabs.${view}`)} className="betty-panel">
        <BettyState kind="empty" title={t("notAvailable", { title: t("metricsSummary") })}>
          <p>{t("metricsUnavailable")}</p>
          <p className="mt-2">
            {t("metricsPending", {
              list: VIEWS[view].map((id) => t(`panels.${id}`)).join(", "),
            })}
          </p>
        </BettyState>
      </div>
      <details>
        <summary className="cursor-pointer text-[13px] font-semibold">{t("previous")}</summary>
        <div className="mt-4">{children}</div>
      </details>
    </section>
  );
}
