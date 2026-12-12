"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/lib/locale-navigation";
import {
  FUTURE_SKILLS_LENSES,
  seaGateStatus,
  type FutureSkillsLens,
} from "@/lib/betty/future-action";
import { BettyFutureAction } from "./betty-future-action";

/**
 * Into the Future — SEA FY27 Future Skills, 5 tabs (country | rp | cluster |
 * account | navigate). RP / cluster / account are separate tabs here, as in
 * source; the 4 skill lenses (lead | ap27 | pipe | soft) are UI state — lens
 * data needs a future-skills aggregate producer, and into-the-future has no
 * imported producer at all. The source SEA gate (feature dashboard-skills,
 * country SEA, industry all) is NOT enforced in BettyOS, which has no
 * per-user feature gate; the note below says so rather than rewiring auth.
 */
export function BettyIntoTheFuture() {
  return (
    <div className="grid min-w-0 gap-5">
      <ForesightDemoEntry />
      <BettyFutureAction moduleId="into-the-future" headerExtra={<BettyFutureSkillsGate />}>
        <BettyFutureSkillsLenses />
      </BettyFutureAction>
    </div>
  );
}

function ForesightDemoEntry() {
  const t = useTranslations("betty.futureAction.foresightDemo");
  return (
    <section
      aria-labelledby="foresight-demo-entry-title"
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="foresight-demo-entry-title" className="font-semibold">
            {t("title")}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--betty-text-muted)]">
            {t("description")}
          </p>
        </div>
        <Link
          href="/betty/foresight-demo"
          className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betty-border)] px-4 text-sm font-medium"
        >
          {t("open")}
        </Link>
      </div>
    </section>
  );
}

function BettyFutureSkillsGate() {
  const t = useTranslations("betty.futureAction");
  const gate = seaGateStatus();
  if (gate.enforced) return null;
  return (
    <section className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="mb-2 font-semibold">{t("seaGate.title")}</h2>
      <p className="text-sm text-[var(--betty-text-muted)]">{t("seaGate.note")}</p>
    </section>
  );
}

function BettyFutureSkillsLenses() {
  const t = useTranslations("betty.futureAction");
  const [lens, setLens] = useState<FutureSkillsLens | "all">("all");
  return (
    <section
      aria-label={t("lenses.label")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("lenses.label")}</h2>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {(["all", ...FUTURE_SKILLS_LENSES] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={lens === option}
            onClick={() => setLens(option)}
            className={`shrink-0 rounded-lg border border-[var(--betty-border)] px-4 py-2 text-sm ${lens === option ? "bg-[var(--betty-accent-100)] text-[var(--betty-accent-900)]" : ""}`}
          >
            {option === "all" ? t("lenses.all") : t(`lenses.${option}`)}
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("lenses.pending")}</p>
    </section>
  );
}
