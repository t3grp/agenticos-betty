"use client";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { marketNumber } from "@/lib/betty/market";
import type { PlanningModule } from "@/lib/betty/planning";
import { PLANNING_PANELS, PLANNING_TABS } from "@/lib/betty/planning-panels";
import { releasedMix, releasedPlan } from "@/lib/betty/planning-views";
import { BETTY_COUNTRIES, parseBettyScope } from "@/lib/betty/scope";
import { BettyJoinerFlow } from "./betty-joiner-flow";
import { BettyPlanningHeader } from "./betty-planning-header";
import { BettyPlanningMetrics } from "./betty-planning-metrics";
import { BettyPlanningPanel } from "./betty-planning-panel";
import { BettyPlanningInputs } from "./betty-planning-inputs";
import { BettyScenarioLayout } from "./betty-scenario-controls";
import { usePlanningWithheld } from "./betty-planning-parts";
import { BettyPageSkeleton, BettyState } from "./betty-state";
import type { BettyTab } from "./betty-tabs";
import { derivedPlanning, planningJoiners } from "@/lib/betty/planning-derived";
import type { LeverMix } from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";

/** What the simulator inputs hold right now, edits included. */
export type PlanningSimulatorState = {
  mix: LeverMix | null;
  joiners: number | null;
  assumptions: ScenarioAssumptions;
};

export function BettyPlanning({
  moduleId,
  children,
}: {
  moduleId: PlanningModule;
  /**
   * Dedicated views render their own workflow sections here (drafts). A function receives the
   * live simulator state, so a section that saves inputs saves what the user edited and not the
   * imported starting point.
   */
  children?: ReactNode | ((simulator: PlanningSimulatorState) => ReactNode);
}) {
  const t = useTranslations("betty.planning");
  const tBetty = useTranslations("betty");
  const withheld = usePlanningWithheld();
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning(moduleId, scope);
  const sections = (query.data?.slices.themeMap ?? [])
    .filter((row) => marketNumber(row, "count", true) !== null)
    .sort((left, right) => Number(left.values.section_order) - Number(right.values.section_order));
  const plan = query.data ? releasedPlan(query.data) : null;
  const partners = (slice: string) =>
    new Set((query.data?.slices[slice] ?? []).map((row) => row.values.label)).size;
  // A tab with nothing imported behind it is left out, as in betty-next.
  const counts: Record<string, number> = {
    "reinvention-partners": partners("partnerFte"),
    attrition: partners("partnerAttrition"),
    "lever-owners": query.data?.slices.levers?.length ?? 0,
  };
  const tabItems: BettyTab[] =
    moduleId === "jtbd"
      ? sections.map((row) => ({
          id: String(row.values.label),
          label:
            row.values._pooled === true
              ? t("pooled")
              : String(row.values.title ?? row.values.label),
          count: String(row.values.count),
        }))
      : PLANNING_TABS[moduleId]
          .filter((id) => counts[id] !== 0)
          .map((id) => ({
            id,
            label: t(`tabs.${id}`),
            count: counts[id] === undefined ? undefined : String(counts[id]),
          }));
  const tabs = tabItems.map((tab) => tab.id);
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
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>
    );
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  const currentMix = mix ?? releasedMix(query.data);
  const targetJoiners = plan ? planningJoiners(query.data) : null;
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
  const panels = PLANNING_PANELS[moduleId].filter(
    (panel) => !panel.tabs.length || panel.tabs.includes(active),
  );
  const headcount = moduleId === "scenario" && active === "headcount-model";
  const country = BETTY_COUNTRIES.find((item) => item.code === scope.country)!;
  // Sliders with nothing to move would only look broken, so they go while the figures are withheld.
  const inputs = (moduleId === "automation" || (headcount && !withheld)) && (
    <BettyPlanningInputs
      mix={currentMix}
      onMix={setMix}
      joiners={currentJoiners}
      onJoiners={setJoiners}
      planned={targetJoiners}
      ceiling={ceiling}
      assumptions={effectiveAssumptions}
      onAssumptions={setAssumptions}
      attritionFromAtp={rateValue !== null}
      scenario={moduleId === "scenario"}
    >
      {currentJoiners !== null && (
        <BettyJoinerFlow data={data} joiners={currentJoiners} country={tBetty(country.labelKey)} />
      )}
    </BettyPlanningInputs>
  );
  const cards = Object.fromEntries(
    panels.map((panel) => [
      panel.id,
      <BettyPlanningPanel
        key={`${active}-${panel.id}`}
        panel={panel}
        data={data}
        rows={(data.slices[panel.slice] ?? []).filter(
          (row) => moduleId !== "jtbd" || row.values.section === active,
        )}
      />,
    ]),
  );
  const empty =
    moduleId === "jtbd"
      ? tabs.length === 0
      : Object.values(query.data.slices).every((rows) => rows.length === 0);
  const content = (
    <>
      {empty && (
        <div className="betty-panel">
          <BettyState kind="empty" title={withheld ?? t("empty")} />
        </div>
      )}
      {headcount ? (
        <BettyScenarioLayout controls={inputs} cards={cards} />
      ) : (
        // Scenario planning also reads the skills and demand imports, so it keeps its panels.
        (!empty || moduleId === "scenario") && (
          <>
            {Object.values(cards)}
            {inputs}
          </>
        )
      )}
    </>
  );
  const body = (
    <section className="grid min-w-0 gap-4">
      <BettyPlanningHeader
        moduleId={moduleId}
        data={data}
        tabs={tabItems}
        active={active}
        onSelect={select}
      />
      {/* One section has no tab strip above it, so it is not a tab's panel. */}
      {tabItems.length > 1 ? (
        <div
          role="tabpanel"
          aria-label={tabItems.find((tab) => tab.id === active)?.label}
          className="grid min-w-0 gap-4"
        >
          {content}
        </div>
      ) : (
        content
      )}
      {typeof children === "function"
        ? children({ mix: currentMix, joiners: currentJoiners, assumptions: effectiveAssumptions })
        : children}
      <p className="text-xs text-[var(--betty-text-muted)]">
        {data.snapshot && !Number.isNaN(Date.parse(data.snapshot)) && (
          <span className="mr-1">{t("snapshot", { date: new Date(data.snapshot) })}</span>
        )}
        <span>{t("excluded")}</span>
      </p>
    </section>
  );
  return moduleId === "automation" ? <BettyPlanningMetrics>{body}</BettyPlanningMetrics> : body;
}
