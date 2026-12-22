"use client";
import { useTranslations } from "next-intl";
import {
  rebalanceScenarioLevers,
  SCENARIO_PRESETS,
  LEVERS,
  type JoinerRange,
  type LeverMix,
} from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";

export function BettyPlanningInputs({
  mix,
  onMix,
  joiners,
  onJoiners,
  range,
  assumptions,
  onAssumptions,
  scenario,
}: {
  mix: LeverMix | null;
  onMix: (mix: LeverMix) => void;
  joiners: number | null;
  onJoiners: (n: number) => void;
  range: JoinerRange | null;
  assumptions: ScenarioAssumptions;
  onAssumptions: (value: ScenarioAssumptions) => void;
  scenario: boolean;
}) {
  const t = useTranslations("betty.planning");
  return (
    <section className="space-y-4 rounded-xl border border-[var(--betty-border)] p-5">
      <h2 className="font-semibold">{t(scenario ? "cockpit" : "joinerInput")}</h2>
      <p className="text-xs text-[var(--betty-text-muted)]">{t("localOnly")}</p>
      {!scenario &&
        (range && joiners !== null ? (
          <label className="grid gap-2 text-sm">
            {t("joiners")}
            {range.min < range.max && (
              <input
                aria-label={t("joiners")}
                type="range"
                min={range.min}
                max={range.max}
                step={range.step}
                value={joiners}
                onChange={(e) => onJoiners(Number(e.target.value))}
              />
            )}
            <output>{joiners}</output>
          </label>
        ) : (
          <p>{t("mixUnavailable")}</p>
        ))}
      {scenario &&
        (mix ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {LEVERS.map((key) => (
              <label key={key} className="grid gap-2 text-sm">
                {t(`labels.${key}`)}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={mix[key]}
                  onChange={(e) => onMix(rebalanceScenarioLevers(mix, key, Number(e.target.value)))}
                />
                <output>{mix[key]}%</output>
              </label>
            ))}
          </div>
        ) : (
          <p>{t("mixUnavailable")}</p>
        ))}
      {scenario && mix && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(SCENARIO_PRESETS).map(([id, value]) => (
            <button
              key={id}
              type="button"
              onClick={() => onMix(value)}
              className="rounded-lg border border-[var(--betty-border)] px-3 py-2 text-sm"
            >
              {t(`presets.${id}`)}
            </button>
          ))}
        </div>
      )}
      {scenario && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm">
            {t("horizon")}
            <select
              value={assumptions.horizon}
              onChange={(e) => onAssumptions({ ...assumptions, horizon: e.target.value })}
            >
              {[3, 6, 9, 12, 24, 36].map((months) => (
                // i18n-exempt: Source simulator control value; the visible option label is translated.
                <option key={months} value={`${months} months`}>
                  {t("months", { count: months })}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm">
            {t("attritionInput")}
            <input
              type="number"
              min={0}
              max={50}
              value={assumptions.attrition}
              onChange={(e) =>
                onAssumptions({
                  ...assumptions,
                  attrition: Math.max(0, Math.min(50, Number(e.target.value))),
                })
              }
            />
          </label>
          <label className="grid gap-2 text-sm">
            {t("leadTime")}
            <input
              type="number"
              min={0}
              max={12}
              value={assumptions.leadTime}
              onChange={(e) =>
                onAssumptions({
                  ...assumptions,
                  leadTime: Math.max(0, Math.min(12, Number(e.target.value))),
                })
              }
            />
          </label>
          <label className="grid gap-2 text-sm">
            {t("confidence")}
            <select
              value={assumptions.confidence}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "High" || value === "Medium" || value === "Low")
                  onAssumptions({ ...assumptions, confidence: value });
              }}
            >
              {(["High", "Medium", "Low"] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`confidenceLevels.${value}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </section>
  );
}
