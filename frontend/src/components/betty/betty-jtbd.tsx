"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { marketNumber } from "@/lib/betty/market";
import { jtbdCountrySections } from "@/lib/betty/planning";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyPlanning } from "./betty-planning";

/**
 * Jobs to be Done — growth themes, deals, sponsors/owners, per-country
 * sections (source `jtbd-preboardui.tsx`). The per-country sections below
 * the panels group theme rows that carry a country; the current M7 aggregate
 * is scoped to the page country only, so until a country-scoped aggregate is
 * imported the sections are pending. Named sponsors, owners and deals are
 * excluded, as the planning view already states.
 */
export function BettyJtbd() {
  return (
    <BettyPlanning moduleId="jtbd">
      <BettyJtbdCountries />
    </BettyPlanning>
  );
}

function BettyJtbdCountries() {
  const t = useTranslations("betty.planning");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning("jtbd", scope);
  if (query.isPending || query.isError || !query.data) return null;
  const sections = jtbdCountrySections(query.data);
  return (
    <section
      aria-label={t("jtbdCountries.title")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("jtbdCountries.title")}</h2>
      {sections.map((section) => (
        <div key={section.country} className="mb-4">
          <h3 className="mb-2 font-semibold">{section.country}</h3>
          <ul className="space-y-2 text-sm">
            {section.themes.map((row) => {
              const count = marketNumber(row, "count", true);
              return (
                <li key={row.key} className="flex justify-between gap-3">
                  <span>{String(row.values.title ?? row.values.label)}</span>
                  <span className="text-[var(--betty-text-muted)]">
                    {count === null ? t("missing") : count}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {sections.length < 2 && (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("jtbdCountries.pending")}</p>
      )}
    </section>
  );
}
