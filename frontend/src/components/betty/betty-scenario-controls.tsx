"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  LEVERS,
  rebalanceScenarioLevers,
  SCENARIO_PRESETS,
  type LeverMix,
} from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";
import { formatShare, LEVER_COLORS, PlanningNote } from "./betty-planning-charts";
import { BettySegments, BettySlider } from "./betty-planning-parts";
import { PlanningCard } from "./betty-planning-views";

const PRESET_IDS = Object.keys(SCENARIO_PRESETS);
/** Rebalancing rounds each share, so a mix this close to a preset still reads as that preset. */
const PRESET_TOLERANCE = 4;
const HORIZON_MONTHS = [3, 6, 9, 12, 24, 36];
const CONFIDENCE = ["High", "Medium", "Low"] as const;

function activePreset(mix: LeverMix): string | null {
  return (
    PRESET_IDS.find((id) =>
      LEVERS.every(
        (lever) => Math.abs(SCENARIO_PRESETS[id]![lever] - mix[lever]) <= PRESET_TOLERANCE,
      ),
    ) ?? null
  );
}

export function BettyScenarioControls({
  mix,
  onMix,
  assumptions,
  onAssumptions,
  attritionFromAtp,
}: {
  mix: LeverMix | null;
  onMix: (mix: LeverMix) => void;
  assumptions: ScenarioAssumptions;
  onAssumptions: (value: ScenarioAssumptions) => void;
  attritionFromAtp: boolean;
}) {
  const t = useTranslations("betty.planning");
  return (
    <>
      <PlanningCard title={t("scenarioMix")} description={t("descriptions.scenarioMix")}>
        {mix ? (
          <>
            <BettySegments
              chips
              label={t("presets.label")}
              options={PRESET_IDS.map((id) => ({ id, label: t(`presets.${id}`) }))}
              value={activePreset(mix)}
              onChange={(id) => onMix(SCENARIO_PRESETS[id]!)}
            />
            <div className="mt-4 grid gap-3">
              {LEVERS.map((lever) => (
                <div key={lever} className="border-t border-[var(--betty-border)] pt-3">
                  <BettySlider
                    label={t(`labels.${lever}`)}
                    hint={t(`leverHints.${lever}`)}
                    dot={LEVER_COLORS[lever]}
                    min={0}
                    max={100}
                    value={mix[lever]}
                    text={formatShare(mix[lever])}
                    onChange={(value) => onMix(rebalanceScenarioLevers(mix, lever, value))}
                  />
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm">{t("mixUnavailable")}</p>
        )}
      </PlanningCard>
      <PlanningCard
        title={t("cockpit")}
        description={t("descriptions.cockpit")}
        action={
          attritionFromAtp ? <span className="betty-chip">{t("attritionBasis")}</span> : undefined
        }
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
          <label className="grid gap-1 text-[13px] font-medium">
            {t("horizon")}
            <select
              className="h-9 rounded-lg border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-2.5 text-sm pointer-coarse:min-h-11"
              value={assumptions.horizon}
              onChange={(event) => onAssumptions({ ...assumptions, horizon: event.target.value })}
            >
              {HORIZON_MONTHS.map((months) => (
                // i18n-exempt: Source simulator control value; the visible option label is translated.
                <option key={months} value={`${months} months`}>
                  {t("months", { count: months })}
                </option>
              ))}
            </select>
          </label>
          <BettySlider
            label={t("attritionInput")}
            min={0}
            max={50}
            value={assumptions.attrition}
            text={formatShare(assumptions.attrition)}
            onChange={(attrition) => onAssumptions({ ...assumptions, attrition })}
          />
          <BettySlider
            label={t("leadTime")}
            min={0}
            max={12}
            value={assumptions.leadTime}
            text={t("months", { count: assumptions.leadTime })}
            onChange={(leadTime) => onAssumptions({ ...assumptions, leadTime })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium">{t("confidence")}</span>
            <BettySegments
              label={t("confidence")}
              options={CONFIDENCE.map((id) => ({ id, label: t(`confidenceLevels.${id}`) }))}
              value={assumptions.confidence}
              onChange={(confidence) => onAssumptions({ ...assumptions, confidence })}
            />
          </div>
          <div className="md:col-span-2 xl:col-span-1">
            <PlanningNote>
              {t(attritionFromAtp ? "assumptionsFromAtp" : "assumptionsWithoutAtp")}
            </PlanningNote>
          </div>
        </div>
      </PlanningCard>
    </>
  );
}

/** Estimates across the page, controls beside the outputs that move with them, detail below. */
export function BettyScenarioLayout({
  controls,
  cards,
}: {
  controls: ReactNode;
  cards: Record<string, ReactNode>;
}) {
  return (
    <>
      {cards.swot}
      {cards.scenarioKpis}
      <div className={`grid min-w-0 items-start gap-4 ${controls ? "xl:grid-cols-3" : ""}`}>
        {controls ? <div className="grid min-w-0 gap-4">{controls}</div> : null}
        <div className={`grid min-w-0 gap-4 ${controls ? "xl:col-span-2" : ""}`}>
          {cards.candidateCoverage}
          {cards.fulfillment}
        </div>
      </div>
      <div className="betty-state-pair grid min-w-0 items-start gap-4 xl:grid-cols-2">
        {cards.quadrant}
        {cards.futurePyramid}
      </div>
    </>
  );
}
