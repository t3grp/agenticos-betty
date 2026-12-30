"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/lib/locale-navigation";
import {
  displayedForesightCount,
  foresightLimits,
  type ForesightPlan,
  type ForesightPlanScenarios,
  type ForesightScenario,
} from "@/lib/betty/foresight-demo";

export function BettyForesightPanels({
  scenarios,
  selectedPlan,
  onPlanChange,
}: {
  scenarios: ForesightPlanScenarios;
  selectedPlan: ForesightPlan;
  onPlanChange: (plan: ForesightPlan) => void;
}) {
  const scenario = scenarios[selectedPlan];
  const t = useTranslations("betty.foresightDemo");
  const limits = foresightLimits();
  const total = (value: number) =>
    scenario.countsWithheld ? t("withheld") : value.toLocaleString();
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const readinessGap = scenario.readinessTarget - scenario.readinessScore;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label={t("pipelineStatus")}>
        <StatusCard title={t("intake")} status={t("intakeStatus")} note={t("intakeNote")} />
        <StatusCard
          title={t("extraction")}
          status={t("extractionStatus")}
          note={t("extractionNote")}
        />
      </div>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("linkedFigures")}>
        <Metric title={t("demand")} value={total(scenario.demand)} note={t("horizon2028")} />
        <Metric title={t("capacity")} value={total(scenario.capacity)} note={t("capacityNote")} />
        <Metric
          title={t("residual")}
          value={total(scenario.residual)}
          note={
            scenario.countsWithheld
              ? t("relatedCountsWithheld")
              : scenario.residual
                ? t("gapOpen")
                : t("gapCovered")
          }
        />
        <Metric
          title={t("readiness")}
          value={scenario.countsWithheld ? t("withheld") : `${scenario.readinessScore}%`}
          note={t("readinessTarget", { value: scenario.readinessTarget })}
        />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
          <h2 className="font-semibold">{t("workforceMix")}</h2>
          <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("workforceNote")}</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Metric title={t("startingEmployees")} value={total(scenario.baselineEmployees)} />
            <Metric title={t("projectedEmployees")} value={total(scenario.projectedEmployees)} />
            <Metric title={t("internalMoves")} value={total(scenario.transferredEmployees)} />
            <Metric title={t("borrowedCapacity")} value={total(scenario.borrow)} />
          </div>
        </section>
        <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
          <h2 className="font-semibold">{t("capacityBySource")}</h2>
          <div className="mt-4 space-y-4">
            {(["ready", "reskill", "hire", "borrow"] as const).map((key) => {
              const value = scenario[key];
              const limit = limits[key];
              return (
                <CapacityRow
                  key={key}
                  name={t(`sources.${key}`)}
                  value={value}
                  limit={limit}
                  scenario={scenario}
                />
              );
            })}
          </div>
          <p className="mt-4 border-t pt-3 text-sm font-medium">
            {t("capacityTotal", {
              value: total(scenario.capacity),
              demand: total(scenario.demand),
            })}
          </p>
        </section>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <EvidencePanel />
        <AssumptionsPanel scenario={scenario} money={money} readinessGap={readinessGap} />
      </div>
      <PlanComparison
        scenarios={scenarios}
        selectedPlan={selectedPlan}
        onPlanChange={onPlanChange}
      />
      <LeverComparison scenario={scenario} />
      <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
        <h2 className="font-semibold">{t("connectedViews")}</h2>
        <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("connectedViewsNote")}</p>
        <nav className="mt-4 flex flex-wrap gap-2" aria-label={t("connectedViews")}>
          <ViewLink href="/betty">{t("executiveLink")}</ViewLink>
          <ViewLink href="/betty/landscape">{t("workforceLink")}</ViewLink>
          <ViewLink href="/betty/readiness">{t("skillsLink")}</ViewLink>
        </nav>
      </section>
    </>
  );
}

function Metric({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <article className="min-w-0 rounded-lg border border-[var(--betty-border)] p-4">
      <p className="text-xs text-[var(--betty-text-muted)]">{title}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-[var(--betty-text-muted)]">{note}</p>}
    </article>
  );
}

function StatusCard({ title, status, note }: { title: string; status: string; note: string }) {
  return (
    <article className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4">
      <p className="text-xs font-medium tracking-wide text-[var(--betty-text-muted)] uppercase">
        {title}
      </p>
      <p className="mt-1 font-semibold">{status}</p>
      <p className="mt-1 text-xs text-[var(--betty-text-muted)]">{note}</p>
    </article>
  );
}

function CapacityRow({
  name,
  value,
  limit,
  scenario,
}: {
  name: string;
  value: number;
  limit: number;
  scenario: ForesightScenario;
}) {
  const t = useTranslations("betty.foresightDemo");
  const visible = displayedForesightCount(value, scenario);
  return (
    <div>
      <div className="mb-1 flex justify-between gap-2 text-sm">
        <span>{name}</span>
        <span className="tabular-nums">
          {visible === null ? t("withheld") : `${visible} / ${limit}`}
        </span>
      </div>
      <div
        className="h-2 rounded-full bg-[var(--betty-accent-100)]"
        role="progressbar"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={visible === null ? undefined : value}
      >
        {!scenario.countsWithheld && (
          <div
            className="h-2 rounded-full bg-[var(--betty-accent-700)]"
            style={{ width: `${Math.min(100, Math.round((value / limit) * 100))}%` }}
          />
        )}
      </div>
    </div>
  );
}

function EvidencePanel() {
  const t = useTranslations("betty.foresightDemo");
  return (
    <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="font-semibold">{t("publicSignal")}</h2>
      <a
        className="mt-2 inline-block font-medium underline"
        href="https://www.weforum.org/media/future-of-jobs-report-2025-78-million-new-job-opportunities-by-2030-but-urgent-upskilling-needed-to-prepare-workforces/"
        target="_blank"
        rel="noreferrer"
      >
        {t("wefTitle")}
      </a>
      <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("wefDate")}</p>
      <p className="mt-3 text-sm">{t("wefSummary")}</p>
      <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{t("signalBoundary")}</p>
    </section>
  );
}

function AssumptionsPanel({
  scenario,
  money,
  readinessGap,
}: {
  scenario: ForesightScenario;
  money: Intl.NumberFormat;
  readinessGap: number;
}) {
  const t = useTranslations("betty.foresightDemo");
  return (
    <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="font-semibold">{t("assumptions")}</h2>
      <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("assumptionsNote")}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Assumption label={t("horizon")} value="2028" />
        <Assumption label={t("currency")} value="USD" />
        <Assumption
          label={t("variableInvestment")}
          value={scenario.countsWithheld ? t("withheld") : money.format(scenario.totalCost)}
        />
        <Assumption
          label={t("readinessGap")}
          value={scenario.countsWithheld ? t("withheld") : `${readinessGap} pts`}
        />
      </dl>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("costAndReadinessNote")}</p>
    </section>
  );
}

function Assumption({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[var(--betty-text-muted)]">{label}</dt>
      <dd className="mt-1 font-medium">{value}</dd>
    </div>
  );
}

function ViewLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-lg border border-[var(--betty-border)] px-3 py-2 text-sm font-medium hover:bg-[var(--betty-accent-100)]"
    >
      {children}
    </Link>
  );
}

function LeverComparison({ scenario }: { scenario: ForesightScenario }) {
  const t = useTranslations("betty.foresightDemo");
  const limits = foresightLimits();
  const total = (value: number) => {
    const visible = displayedForesightCount(value, scenario);
    return visible === null ? t("withheld") : visible.toLocaleString();
  };
  const choices = [
    { id: "ready", key: "ready" as const, count: scenario.ready, cost: 0, months: 0 },
    { id: "reskill", key: "reskill" as const, count: scenario.reskill, cost: 6000, months: 3 },
    { id: "hire", key: "hire" as const, count: scenario.hire, cost: 25000, months: 4 },
    { id: "borrow", key: "borrow" as const, count: scenario.borrow, cost: 12000, months: 1 },
  ];
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  return (
    <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="font-semibold">{t("leverComparison")}</h2>
      <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("leverComparisonNote")}</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {choices.map((choice) => (
          <article key={choice.id} className="rounded-lg border border-[var(--betty-border)] p-4">
            <h3 className="font-medium">{t(`sources.${choice.key}`)}</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <Assumption label={t("plannedCapacity")} value={total(choice.count)} />
              <Assumption
                label={t("unitCost")}
                value={t("costPerFte", { value: money.format(choice.cost) })}
              />
              <Assumption
                label={t("timeToCapacity")}
                value={t("months", { value: choice.months })}
              />
              <Assumption
                label={t("capacityLimit")}
                value={t("limitFte", { value: limits[choice.key] })}
              />
            </dl>
          </article>
        ))}
      </div>
      <p className="mt-4 text-sm font-medium">
        {t("mixTotal", {
          capacity: total(scenario.capacity),
          demand: total(scenario.demand),
        })}
      </p>
      <p className="mt-1 text-xs text-[var(--betty-text-muted)]">{t("noDoubleCount")}</p>
    </section>
  );
}

function PlanComparison({
  scenarios,
  selectedPlan,
  onPlanChange,
}: {
  scenarios: ForesightPlanScenarios;
  selectedPlan: ForesightPlan;
  onPlanChange: (plan: ForesightPlan) => void;
}) {
  const t = useTranslations("betty.foresightDemo");
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const plans: ForesightPlan[] = ["balanced", "temporary"];

  return (
    <fieldset className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <legend className="px-1 font-semibold">{t("planComparison")}</legend>
      <p className="text-sm text-[var(--betty-text-muted)]">{t("planComparisonNote")}</p>
      <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
        {plans.map((plan) => {
          const scenario = scenarios[plan];
          const selected = selectedPlan === plan;
          const value = (count: number) =>
            scenario.countsWithheld ? t("withheld") : count.toLocaleString();
          return (
            <label
              key={plan}
              className={`grid min-w-0 cursor-pointer gap-3 rounded-lg border p-4 ${selected ? "border-[var(--betty-accent-700)] bg-[var(--betty-accent-100)]" : "border-[var(--betty-border)]"}`}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="foresight-plan"
                  value={plan}
                  checked={selected}
                  onChange={() => onPlanChange(plan)}
                />
                {t(`plans.${plan}`)}
                {selected ? <span className="text-xs">· {t("selected")}</span> : null}
              </span>
              <dl className="grid gap-2 text-sm">
                <Assumption
                  label={t("planMixLabel")}
                  value={
                    scenario.countsWithheld
                      ? t("withheld")
                      : t("planMix", {
                          ready: value(scenario.ready),
                          reskill: value(scenario.reskill),
                          hire: value(scenario.hire),
                          borrow: value(scenario.borrow),
                        })
                  }
                />
                <Assumption
                  label={t("planCoverage")}
                  value={
                    scenario.countsWithheld
                      ? t("withheld")
                      : t("capacityTotal", {
                          value: value(scenario.capacity),
                          demand: value(scenario.demand),
                        })
                  }
                />
                <Assumption label={t("residual")} value={value(scenario.residual)} />
                <Assumption
                  label={t("variableInvestment")}
                  value={scenario.countsWithheld ? t("withheld") : money.format(scenario.totalCost)}
                />
                <Assumption
                  label={t("timeToCapacity")}
                  value={
                    scenario.countsWithheld
                      ? t("withheld")
                      : t("months", { value: scenario.leadTimeMonths })
                  }
                />
                <Assumption
                  label={t("internalMoves")}
                  value={value(scenario.transferredEmployees)}
                />
              </dl>
              <p className="text-xs text-[var(--betty-text-muted)]">
                {scenario.countsWithheld
                  ? t("relatedCountsWithheld")
                  : t("transferDisplacement", { value: scenario.transferredEmployees })}
              </p>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
