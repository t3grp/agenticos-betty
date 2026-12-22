"use client";
import { useTranslations } from "next-intl";
import { LEVERS } from "@/lib/betty/planning";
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
    <BettyFutureAction moduleId="action">
      {(activeTab) => (
        <>
          {activeTab === "owners" ? <BettyActionOwnerGrid /> : null}
          <BettyApprovedInputsDetail />
        </>
      )}
    </BettyFutureAction>
  );
}

/** Generic lever lanes only; named owners and action rows remain gated under #100. */
function BettyActionOwnerGrid() {
  const t = useTranslations("betty.futureAction.ownerGrid");
  const planning = useTranslations("betty.planning");
  return (
    <section
      aria-label={t("title")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("note")}</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {LEVERS.map((lever) => (
          <li
            key={lever}
            className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[var(--betty-border)] p-4"
          >
            <span className="font-medium">{planning(`labels.${lever}`)}</span>
            <span className="shrink-0 rounded-full bg-[var(--betty-accent-100)] px-2 py-1 text-xs">
              {t("ownerPending")}
            </span>
          </li>
        ))}
      </ul>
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
