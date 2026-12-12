"use client";
import { Fragment, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { marketNumber, type MarketRow } from "@/lib/betty/market";
import { planningMix, type PlanningData, type PlanningModule } from "@/lib/betty/planning";
import { PLANNING_PANELS, PLANNING_TABS } from "@/lib/betty/planning-panels";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyPlanningMetrics } from "./betty-planning-metrics";
import { BettyPlanningPanel } from "./betty-planning-panel";
import { BettyPlanningInputs } from "./betty-planning-inputs";
import { derivedPlanning, planningJoiners } from "@/lib/betty/planning-derived";
import type { LeverMix } from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";

/** What the simulator inputs hold right now, edits included. */
export type PlanningSimulatorState = {
  mix: LeverMix | null;
  joiners: number | null;
  assumptions: ScenarioAssumptions;
};

export type PlanningPanelRenderer = (
  panel: (typeof PLANNING_PANELS)[PlanningModule][number],
  rows: MarketRow[],
  data: PlanningData,
  simulator: PlanningSimulatorState,
) => ReactNode | undefined;

export function BettyPlanning({
  moduleId,
  children,
  panelRenderer,
}: {
  moduleId: PlanningModule;
  /**
   * Dedicated views render their own workflow sections here (drafts, lever owners, country
   * sections). A function receives the live simulator state, so a section that saves inputs
   * saves what the user edited and not the imported starting point.
   */
  children?: ReactNode | ((simulator: PlanningSimulatorState) => ReactNode);
  /** Replace selected generic tables with module-specific aggregate panels. */
  panelRenderer?: PlanningPanelRenderer;
}) {
  const t = useTranslations("betty.planning");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning(moduleId, scope);
  const sections = (query.data?.slices.themeMap ?? [])
    .filter((row) => marketNumber(row, "count", true) !== null)
    .sort((left, right) => Number(left.values.section_order) - Number(right.values.section_order));
  const tabs =
    moduleId === "jtbd" ? sections.map((row) => String(row.values.label)) : PLANNING_TABS[moduleId];
  const [horizon, setHorizon] = useState("FY27");
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  const [mix, setMix] = useState<LeverMix | null>(null);
  const [joiners, setJoiners] = useState<number | null>(null);
  const [assumptions, setAssumptions] = useState<ScenarioAssumptions | null>(null);
  const [lastScope, setLastScope] = useState(`${moduleId}/${scope.country}/${scope.sector}`);
  const scopeKey = `${moduleId}/${scope.country}/${scope.sector}`;
  if (lastScope !== scopeKey) {
    setLastScope(scopeKey);
    setMix(null);
    setJoiners(null);
    setAssumptions(null);
  }
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  const active = candidate && tabs.includes(candidate) ? candidate : (tabs[0] ?? "");
  function select(tab: string) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  const currentMix = mix ?? planningMix(query.data);
  const targetJoiners = planningJoiners(query.data);
  const ceiling =
    targetJoiners !== null && targetJoiners > 0 ? Math.round(targetJoiners * 1.25) : 1000;
  const currentJoiners = joiners ?? targetJoiners;
  const rate = query.data.slices.atpRates?.find((row) => row.values.period === "FY27");
  const rateValue = rate ? marketNumber(rate, "value") : null;
  const effectiveAssumptions: ScenarioAssumptions = assumptions ?? {
    country: scope.country,
    // i18n-exempt: Source simulator control value, not visible copy.
    horizon: "12 months",
    attrition: rateValue === null ? 0 : Math.round(rateValue * 100),
    leadTime: 0,
    confidence: "Medium",
  };
  const data = derivedPlanning(query.data, currentMix, currentJoiners, effectiveAssumptions);
  const panels = PLANNING_PANELS[moduleId].filter((panel) =>
    moduleId === "jtbd"
      ? !panel.period || panel.period === horizon
      : !panel.tabs.length || panel.tabs.includes(active),
  );
  const body = (
    <section className="min-w-0 space-y-6">
      <header data-tour={`betty-${moduleId}`}>
        <h1 className="text-2xl font-semibold">{t(`titles.${moduleId}`)}</h1>
        {data.snapshot && (
          <p className="mt-1 text-xs text-[var(--betty-text-muted)]">
            {t("snapshot", { date: data.snapshot })}
          </p>
        )}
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
            {moduleId === "jtbd"
              ? (() => {
                  const section = sections.find((row) => row.values.label === tab)!;
                  return `${String(section.values.title ?? section.values.label)} (${section.values.count})`;
                })()
              : t(`tabs.${tab}`)}
          </button>
        ))}
      </div>
      {moduleId === "jtbd" && (
        <div className="flex gap-2">
          {/* i18n-exempt: Source period identifiers; visible horizon labels use catalog keys. */}
          {["FY27", "FY28 & beyond"].map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={horizon === period}
              onClick={() => setHorizon(period)}
              className="rounded-lg border border-[var(--betty-border)] px-4 py-2 text-sm"
            >
              {t(period === "FY27" ? "tabs.fy27" : "tabs.fy28")}
            </button>
          ))}
        </div>
      )}
      {(moduleId === "automation" || (moduleId === "scenario" && active === "headcount-model")) && (
        <BettyPlanningInputs
          mix={currentMix}
          onMix={setMix}
          joiners={currentJoiners}
          onJoiners={setJoiners}
          ceiling={ceiling}
          assumptions={effectiveAssumptions}
          onAssumptions={setAssumptions}
          scenario={moduleId === "scenario"}
        />
      )}
      {Object.values(query.data.slices).every((rows) => rows.length === 0) && (
        <p role="status">{t("empty")}</p>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {panels.map((panel) => {
          const rows = (data.slices[panel.slice] ?? []).filter(
            (row) =>
              (moduleId !== "jtbd" ||
                (panel.slice === "themeMap"
                  ? row.values.label === active
                  : panel.slice !== "pipelineThemes" || row.values.section === active)) &&
              (!panel.metric || row.values.metric === panel.metric) &&
              (!panel.period || row.values.period === panel.period),
          );
          const customPanel = panelRenderer?.(panel, rows, data, {
            mix: currentMix,
            joiners: currentJoiners,
            assumptions: effectiveAssumptions,
          });
          return customPanel === undefined ? (
            <BettyPlanningPanel key={panel.id} panel={panel} rows={rows} />
          ) : (
            <Fragment key={panel.id}>{customPanel}</Fragment>
          );
        })}
      </div>
      {typeof children === "function"
        ? children({ mix: currentMix, joiners: currentJoiners, assumptions: effectiveAssumptions })
        : children}
      <p className="text-xs text-[var(--betty-text-muted)]">{t("excluded")}</p>
    </section>
  );
  return moduleId === "automation" ? <BettyPlanningMetrics>{body}</BettyPlanningMetrics> : body;
}
