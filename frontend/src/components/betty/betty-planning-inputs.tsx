"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LEVERS, type LeverMix } from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";
import { joinerPresets } from "@/lib/betty/planning-views";
import { formatCount, PlanningNote } from "./betty-planning-charts";
import { BettySegments, BettySlider } from "./betty-planning-parts";
import { PlanningCard } from "./betty-planning-views";
import { BettyScenarioControls } from "./betty-scenario-controls";

export function BettyPlanningInputs({
  mix,
  onMix,
  joiners,
  onJoiners,
  planned,
  ceiling,
  assumptions,
  onAssumptions,
  attritionFromAtp,
  scenario,
  children,
}: {
  mix: LeverMix | null;
  onMix: (mix: LeverMix) => void;
  joiners: number | null;
  onJoiners: (n: number) => void;
  /** The imported FY27 joiner total the presets are shares of. */
  planned: number | null;
  ceiling: number;
  assumptions: ScenarioAssumptions;
  onAssumptions: (value: ScenarioAssumptions) => void;
  attritionFromAtp: boolean;
  scenario: boolean;
  /** What moves with the joiner volume. */
  children?: ReactNode;
}) {
  const t = useTranslations("betty.planning");
  if (scenario)
    return (
      <BettyScenarioControls
        mix={mix}
        onMix={onMix}
        assumptions={assumptions}
        onAssumptions={onAssumptions}
        attritionFromAtp={attritionFromAtp}
      />
    );
  const smallest = mix ? Math.min(...LEVERS.map((lever) => mix[lever])) : 0;
  const step = smallest > 0 ? Math.ceil(600 / smallest) : 0;
  const floor = smallest > 0 ? Math.ceil(500 / smallest) : 0;
  const min =
    planned !== null && step > 0 ? planned - Math.floor((planned - floor) / step) * step : 0;
  const max =
    planned !== null && step > 0 ? planned + Math.floor((ceiling - planned) / step) * step : 0;
  const range =
    planned !== null && mix && smallest > 0 && min <= planned && max >= planned
      ? { min, max, step }
      : null;
  const presets = planned === null || !range ? [] : joinerPresets(planned, range);
  return (
    <PlanningCard title={t("joinerInput")} description={t("descriptions.joinerInput")}>
      <div className="grid min-w-0 gap-4">
        {joiners !== null && planned !== null && range ? (
          <div className="grid gap-3">
            {range.min < range.max && (
              <BettySlider
                label={t("joiners")}
                {...range}
                value={joiners}
                text={formatCount(joiners)}
                onChange={onJoiners}
              />
            )}
            <div className="betty-presets">
              <BettySegments
                chips
                label={t("joinerPresets.label")}
                options={presets.map(({ key, value }) => ({
                  id: String(value),
                  label: t(`joinerPresets.${key}`, { count: formatCount(value) }),
                }))}
                value={String(joiners)}
                onChange={(value) => onJoiners(Number(value))}
              />
            </div>
            {children}
          </div>
        ) : (
          <p className="text-sm">{t("joinersUnavailable")}</p>
        )}
        <PlanningNote>{t("localOnly")}</PlanningNote>
      </div>
    </PlanningCard>
  );
}
