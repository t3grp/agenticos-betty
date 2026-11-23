"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { leverOwnerWorkflow } from "@/lib/betty/planning";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyPlanning } from "./betty-planning";

/**
 * Automation (talent planning) — headcount & ATP, reinvention partners,
 * attrition, lever owners, 4 tabs. The lever-owner workflow below the panels
 * is pending: no imported aggregate names a lever owner, so every lever
 * shows owner-pending until a planning API / approval workflow supplies one.
 */
export function BettyAutomation() {
  return (
    <BettyPlanning moduleId="automation">
      <BettyLeverOwners />
    </BettyPlanning>
  );
}

function BettyLeverOwners() {
  const t = useTranslations("betty.planning");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning("automation", scope);
  if (query.isPending || query.isError || !query.data) return null;
  const owners = leverOwnerWorkflow(query.data);
  return (
    <section
      aria-label={t("panels.leverOwners")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("panels.leverOwners")}</h2>
      <ul className="space-y-2 text-sm">
        {owners.map((owner) => (
          <li key={owner.lever} className="flex justify-between gap-3">
            <span>{t(`labels.${owner.lever}`)}</span>
            <span className="text-[var(--betty-text-muted)]">{t("unavailable")}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("owners.pending")}</p>
    </section>
  );
}
