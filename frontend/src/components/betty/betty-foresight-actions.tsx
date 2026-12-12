"use client";

import { useTranslations } from "next-intl";
import {
  displayedForesightCount,
  foresightLimits,
  type ForesightAction,
  type ForesightActionId,
  type ForesightScenario,
} from "@/lib/betty/foresight-demo";

const TARGET_KEYS: Record<ForesightActionId, keyof ForesightScenario> = {
  reskill: "reskill",
  hire: "hire",
  borrow: "borrow",
  gap: "residual",
};

export function BettyForesightActions({
  actions,
  setActions,
  scenario,
}: {
  actions: ForesightAction[];
  setActions: (actions: ForesightAction[]) => void;
  scenario: ForesightScenario;
}) {
  const t = useTranslations("betty.foresightDemo");
  function update(id: ForesightActionId, patch: Partial<ForesightAction>) {
    setActions(actions.map((action) => (action.id === id ? { ...action, ...patch } : action)));
  }
  return (
    <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("actionRegister")}</h2>
          <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("actionRegisterNote")}</p>
        </div>
        {scenario.countsWithheld && (
          <p className="text-sm font-medium">{t("relatedCountsWithheld")}</p>
        )}
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {actions.map((action) => {
          const target = scenario[TARGET_KEYS[action.id]] as number;
          const shownTarget = displayedForesightCount(target, scenario);
          return (
            <article key={action.id} className="rounded-lg border border-[var(--betty-border)] p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-medium">{t(`actions.${action.id}`)}</h3>
                <span className="rounded-full bg-[var(--betty-accent-100)] px-2 py-1 text-xs">
                  {shownTarget === null ? t("withheld") : t("targetFte", { value: shownTarget })}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs">
                  {t("owner")}
                  <input
                    className="rounded-md border px-2 py-2 text-sm"
                    value={action.owner}
                    onChange={(event) => update(action.id, { owner: event.target.value })}
                  />
                </label>
                <label className="grid gap-1 text-xs">
                  {t("deadline")}
                  <input
                    className="rounded-md border px-2 py-2 text-sm"
                    type="date"
                    value={action.deadline}
                    onChange={(event) => update(action.id, { deadline: event.target.value })}
                  />
                </label>
              </div>
              <label className="mt-4 grid gap-1 text-xs">
                {t("progress", { value: action.progress })}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={action.progress}
                  onChange={(event) => update(action.id, { progress: Number(event.target.value) })}
                  aria-valuetext={t("progressValue", { value: action.progress })}
                />
              </label>
              <label className="mt-3 grid gap-1 text-xs">
                {t("outcomeMeasure")}
                <input
                  className="rounded-md border px-2 py-2 text-sm"
                  value={action.outcome}
                  onChange={(event) => update(action.id, { outcome: event.target.value })}
                />
              </label>
            </article>
          );
        })}
      </div>
      <BoardRecommendation scenario={scenario} />
    </section>
  );
}

function BoardRecommendation({ scenario }: { scenario: ForesightScenario }) {
  const t = useTranslations("betty.foresightDemo");
  const limits = foresightLimits();
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const copy = scenario.countsWithheld
    ? t("withheldRecommendation")
    : scenario.residual > 0
      ? t("gapRecommendation", { gap: scenario.residual })
      : t("coveredRecommendation");
  const details = scenario.countsWithheld
    ? t("withheld")
    : t("selectedPlanDetails", {
        mix: t("planMix", {
          ready: scenario.ready,
          reskill: scenario.reskill,
          hire: scenario.hire,
          borrow: scenario.borrow,
        }),
        cost: money.format(scenario.totalCost),
        months: t("months", { value: scenario.leadTimeMonths }),
      });
  return (
    <section className="mt-5 rounded-lg bg-[var(--betty-accent-100)] p-4 print:break-inside-avoid">
      <p className="text-xs font-semibold tracking-wide uppercase">{t("boardRecommendation")}</p>
      <p className="mt-2 font-medium">{copy}</p>
      <p className="mt-2 font-medium">
        {t("selectedPlanSummary", { plan: t(`plans.${scenario.plan}`) })}
      </p>
      <p className="mt-1 text-sm">{details}</p>
      <p className="mt-1 text-sm">{t(`planTradeoffs.${scenario.plan}`)}</p>
      <p className="mt-2 text-sm">
        {t("capacityGuard", {
          ready: limits.ready,
          reskill: limits.reskill,
          hire: limits.hire,
          borrow: limits.borrow,
        })}
      </p>
      <p className="mt-2 text-xs">{t("recommendationCaveat")}</p>
    </section>
  );
}
