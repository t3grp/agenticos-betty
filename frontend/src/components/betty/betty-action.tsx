"use client";
import { useTranslations } from "next-intl";
import { approvedInputsStatus } from "@/lib/betty/future-action";
import { BettyFutureAction } from "./betty-future-action";

/**
 * Action planning — scenarios + recommended interventions (source
 * `action-planning.tsx`, 5 tabs). Interventions-by-level aggregates exist for
 * SG only; the approved-inputs pipeline below the panels is pending — the
 * source loader (`fetchApprovedCountryPlanningInputs`) has no Tables producer
 * — and there is no action-registry execution in BettyOS.
 */
export function BettyAction() {
  return (
    <BettyFutureAction moduleId="action" headerExtra={<BettyApprovedInputs />}>
      <BettyApprovedInputsDetail />
    </BettyFutureAction>
  );
}

function BettyApprovedInputs() {
  const t = useTranslations("betty.futureAction");
  const inputs = approvedInputsStatus();
  if (inputs.status !== "pending") return null;
  return (
    <section className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="mb-2 font-semibold">{t("approvedInputs.title")}</h2>
      <p className="text-sm text-[var(--betty-text-muted)]">{t("approvedInputs.pending")}</p>
    </section>
  );
}

function BettyApprovedInputsDetail() {
  const t = useTranslations("betty.futureAction");
  const inputs = approvedInputsStatus();
  if (inputs.status !== "pending") return null;
  return (
    <section
      aria-label={t("approvedInputs.title")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("approvedInputs.title")}</h2>
      <p className="text-sm text-[var(--betty-text-muted)]">{t("approvedInputs.pending")}</p>
    </section>
  );
}
