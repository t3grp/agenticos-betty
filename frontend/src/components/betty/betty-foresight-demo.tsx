"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  calculateForesightPlanScenarios,
  FORESIGHT_ADOPTION_LEVELS,
  type ForesightAction,
  type ForesightPlan,
} from "@/lib/betty/foresight-demo";
import { BettyForesightActions } from "./betty-foresight-actions";
import { BettyForesightPanels } from "./betty-foresight-panels";

export function BettyForesightDemo() {
  const t = useTranslations("betty.foresightDemo");
  const [adoption, setAdoption] = useState<number>(30);
  const [plan, setPlan] = useState<ForesightPlan>("balanced");
  const createActions = (): ForesightAction[] => [
    {
      id: "reskill",
      owner: t("owners.learning"),
      deadline: "2027-06-30",
      progress: 20,
      outcome: t("outcomes.reskill"),
    },
    {
      id: "hire",
      owner: t("owners.talent"),
      deadline: "2027-09-30",
      progress: 10,
      outcome: t("outcomes.hire"),
    },
    {
      id: "borrow",
      owner: t("owners.delivery"),
      deadline: "2027-03-31",
      progress: 40,
      outcome: t("outcomes.borrow"),
    },
    {
      id: "gap",
      owner: t("owners.programme"),
      deadline: "2027-12-31",
      progress: 0,
      outcome: t("outcomes.gap"),
    },
  ];
  const [actions, setActions] = useState<ForesightAction[]>(createActions);
  const scenarios = calculateForesightPlanScenarios(adoption);
  const scenario = scenarios[plan];
  const reset = () => {
    setAdoption(30);
    setPlan("balanced");
    setActions(createActions());
  };

  return (
    <main className="betty-foresight-demo mx-auto max-w-7xl min-w-0 space-y-5 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex rounded-full bg-[var(--betty-accent-100)] px-3 py-1 text-xs font-semibold text-[var(--betty-accent-900)]">
            {t("badge")}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--betty-text-muted)]">{t("intro")}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button type="button" onClick={reset} className="rounded-lg border px-3 py-2 text-sm">
            {t("reset")}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-[var(--betty-accent-700)] px-3 py-2 text-sm text-white"
          >
            {t("print")}
          </button>
        </div>
      </header>
      <p
        role="note"
        className="rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-3 text-sm"
      >
        {t("localOnly")}
      </p>
      <section className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
        <label
          htmlFor="foresight-adoption"
          className="flex flex-wrap items-center justify-between gap-2 font-medium"
        >
          <span>{t("adoption")}</span>
          <strong className="tabular-nums">{adoption}%</strong>
        </label>
        <input
          id="foresight-adoption"
          type="range"
          min={10}
          max={50}
          step={10}
          value={adoption}
          onChange={(event) => setAdoption(Number(event.target.value))}
          aria-valuetext={t("adoptionValue", { value: adoption })}
          className="mt-4 w-full accent-[var(--betty-accent-700)]"
        />
        <div className="mt-1 flex justify-between text-xs text-[var(--betty-text-muted)]">
          {FORESIGHT_ADOPTION_LEVELS.map((value) => (
            <span key={value}>{value}%</span>
          ))}
        </div>
      </section>
      <BettyForesightPanels
        scenarios={scenarios}
        selectedPlan={plan}
        onPlanChange={setPlan}
      />
      <BettyForesightActions
        actions={actions}
        setActions={setActions}
        scenario={scenario}
        alternativeScenario={scenarios[plan === "balanced" ? "temporary" : "balanced"]}
      />
    </main>
  );
}
