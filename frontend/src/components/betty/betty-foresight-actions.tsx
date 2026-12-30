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
  alternativeScenario,
}: {
  actions: ForesightAction[];
  setActions: (actions: ForesightAction[]) => void;
  scenario: ForesightScenario;
  alternativeScenario: ForesightScenario;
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
      <BoardRecommendation scenario={scenario} alternativeScenario={alternativeScenario} />
    </section>
  );
}

function BoardRecommendation({
  scenario,
  alternativeScenario,
}: {
  scenario: ForesightScenario;
  alternativeScenario: ForesightScenario;
}) {
  const t = useTranslations("betty.foresightDemo");
  const limits = foresightLimits();
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const plansMatch = sameAllocation(scenario, alternativeScenario);
  const copy = scenario.countsWithheld
    ? t("withheldRecommendation")
    : scenario.residual > 0
      ? plansMatch
        ? t("samePlanGapRecommendation", { gap: scenario.residual })
        : t("gapRecommendation", { gap: scenario.residual })
      : plansMatch
        ? t("samePlanRecommendation")
        : scenario.borrow > 0
          ? scenario.hire === 0
            ? t("temporaryCoverExpiryRecommendation", { borrowed: scenario.borrow })
            : t("temporaryMixRecommendation", {
                borrowed: scenario.borrow,
                hires: scenario.hire,
              })
          : scenario.hire > 0
            ? t("hiringMixRecommendation", { hires: scenario.hire })
            : t("internalMixRecommendation", { reskilled: scenario.reskill });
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
      <PlanComparisonSummary scenario={scenario} alternativeScenario={alternativeScenario} />
      <p className="mt-2 text-sm">
        {scenario.countsWithheld
          ? t("relatedCountsWithheld")
          : t("transferDisplacement", { value: scenario.transferredEmployees })}
      </p>
      <p className="mt-2 text-xs">{t("costPeriodNote")}</p>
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

function PlanComparisonSummary({
  scenario,
  alternativeScenario,
}: {
  scenario: ForesightScenario;
  alternativeScenario: ForesightScenario;
}) {
  const t = useTranslations("betty.foresightDemo");
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const hidden = scenario.countsWithheld || alternativeScenario.countsWithheld;
  const plansMatch = sameAllocation(scenario, alternativeScenario);

  if (hidden) {
    return <p className="mt-3 text-sm">{t("relatedCountsWithheld")}</p>;
  }

  if (plansMatch) {
    return null;
  }

  const countDifference = (value: number, otherValue: number) => {
    const delta = value - otherValue;
    if (delta === 0) return t("comparisonValues.same");
    if (Math.abs(delta) < 5) return t("withheld");
    return t(delta > 0 ? "comparisonValues.countMore" : "comparisonValues.countFewer", {
      value: Math.abs(delta),
    });
  };
  const costDifference = scenario.totalCost - alternativeScenario.totalCost;
  const timeDifference = scenario.leadTimeMonths - alternativeScenario.leadTimeMonths;
  const moneyDifference =
    costDifference === 0
      ? t("comparisonValues.same")
      : t(costDifference > 0 ? "comparisonValues.costMore" : "comparisonValues.costLess", {
          value: money.format(Math.abs(costDifference)),
        });
  const timeComparison =
    timeDifference === 0
      ? t("comparisonValues.sameTime")
      : t(timeDifference > 0 ? "comparisonValues.timeLater" : "comparisonValues.timeSooner", {
          value: Math.abs(timeDifference),
        });
  const rows = [
    [t("comparisonMetrics.hires"), countDifference(scenario.hire, alternativeScenario.hire)],
    [t("comparisonMetrics.borrowed"), countDifference(scenario.borrow, alternativeScenario.borrow)],
    [
      t("comparisonMetrics.internalMoves"),
      countDifference(scenario.transferredEmployees, alternativeScenario.transferredEmployees),
    ],
    [t("comparisonMetrics.cost"), moneyDifference],
    [t("comparisonMetrics.time"), timeComparison],
  ];

  return (
    <div className="mt-3 rounded-md border border-[var(--betty-border)] p-3 print:break-inside-avoid">
      <p className="text-xs font-semibold">
        {t("comparisonHeading", { plan: t(`plans.${alternativeScenario.plan}`) })}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[var(--betty-text-muted)]">{label}</dt>
            <dd className="mt-1 font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function sameAllocation(scenario: ForesightScenario, alternative: ForesightScenario) {
  return (
    scenario.demand === alternative.demand &&
    scenario.ready === alternative.ready &&
    scenario.reskill === alternative.reskill &&
    scenario.hire === alternative.hire &&
    scenario.borrow === alternative.borrow &&
    scenario.capacity === alternative.capacity &&
    scenario.residual === alternative.residual &&
    scenario.totalCost === alternative.totalCost &&
    scenario.leadTimeMonths === alternative.leadTimeMonths
  );
}
