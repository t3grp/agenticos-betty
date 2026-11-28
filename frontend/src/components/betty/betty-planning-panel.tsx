"use client";
import { useTranslations } from "next-intl";
import type { MarketRow } from "@/lib/betty/market";
import { planningMetric, LEVERS } from "@/lib/betty/planning";
import type { PlanningPanel } from "@/lib/betty/planning-panels";

export function BettyPlanningPanel({ panel, rows }: { panel: PlanningPanel; rows: MarketRow[] }) {
  const t = useTranslations("betty.planning");
  const label = (row: MarketRow) =>
    row.values._pooled === true
      ? // i18n-exempt: Aggregate source bucket key; the displayed label uses the catalog.
        t(/remaining/i.test(String(row.values.label)) ? "tail" : "pooled")
      : (LEVERS as readonly string[]).includes(String(row.values.label)) ||
          [
            "carried",
            "new",
            "estimatedRoles",
            "weightedLead",
            "scenarioCost",
            "withoutCandidates",
            "voluntary",
            "involuntary",
          ].includes(String(row.values.label))
        ? t(`labels.${String(row.values.label)}`)
        : String(row.values.title ?? row.values.label ?? "");
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="mb-4 font-semibold">{t(`panels.${panel.id}`)}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t(
            panel.reason === "excluded"
              ? "excludedPanel"
              : panel.reason === "producer"
                ? "producerUnavailable"
                : "unavailable",
          )}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t(`panels.${panel.id}`)}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left">
                  {t("category")}
                </th>
                <th scope="col" className="pb-3 text-right">
                  {t("period")}
                </th>
                <th scope="col" className="pb-3 pl-4 text-right">
                  {t("value")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 pr-3 text-left font-normal break-words">
                    {label(row)}
                  </th>
                  <td className="py-3 text-right whitespace-nowrap">
                    {String(row.values.period ?? "")}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap tabular-nums">
                    {row.values.unit === "weeks"
                      ? t("weeks", { value: planningMetric(row) ?? t("missing") })
                      : (planningMetric(row) ?? t(row.withheld ? "hidden" : "missing"))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
