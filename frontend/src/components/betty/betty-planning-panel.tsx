"use client";
import { useTranslations } from "next-intl";
import type { MarketRow } from "@/lib/betty/market";
import { planningMetric, LEVERS, type PlanningData } from "@/lib/betty/planning";
import type { PlanningPanel } from "@/lib/betty/planning-panels";
import { rankedRows } from "@/lib/betty/planning-views";
import { BettyStateRow, usePlanningWithheld } from "./betty-planning-parts";
import { PLANNING_VIEWS, PlanningCard } from "./betty-planning-views";

const TRANSLATED = [
  ...LEVERS,
  "estimatedRoles",
  "weightedLead",
  "scenarioCost",
  "withoutCandidates",
] as readonly string[];

export function BettyPlanningPanel({
  panel,
  rows,
  data,
}: {
  panel: PlanningPanel;
  rows: MarketRow[];
  /** The derived page data; panels with a chart read more than their own slice. */
  data?: PlanningData;
}) {
  const t = useTranslations("betty.planning");
  const withheld = usePlanningWithheld();
  const View = data && !panel.reason ? PLANNING_VIEWS[panel.id] : undefined;
  if (View) return <View panel={panel} rows={rows} data={data!} />;
  const title = t(`panels.${panel.id}`);
  if (panel.reason || rows.length === 0) {
    const planned = panel.reason === "planned";
    return (
      <BettyStateRow planned={planned} title={t(planned ? "planned" : "notAvailable", { title })}>
        {panel.reason === "excluded"
          ? t("excludedPanel")
          : panel.reason
            ? t(`reasons.${panel.id}`)
            : withheld}
      </BettyStateRow>
    );
  }
  const label = (row: MarketRow) =>
    row.values._pooled === true
      ? // i18n-exempt: Aggregate source bucket key; the displayed label uses the catalog.
        t(/remaining/i.test(String(row.values.label)) ? "tail" : "pooled")
      : TRANSLATED.includes(String(row.values.label))
        ? t(`labels.${String(row.values.label)}`)
        : String(row.values.title ?? row.values.label ?? "");
  const periods = rows.some((row) => row.values.period);
  return (
    <PlanningCard title={title}>
      <div className="overflow-x-auto">
        <table className="betty-table">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {t("category")}
              </th>
              {periods && (
                <th scope="col" className="text-right">
                  {t("period")}
                </th>
              )}
              <th scope="col" className="text-right">
                {t("value")}
              </th>
            </tr>
          </thead>
          <tbody>
            {(panel.ranked ? rankedRows(rows) : rows).map((row) => (
              <tr key={row.key}>
                <th scope="row" className="text-left break-words">
                  {label(row)}
                </th>
                {periods && (
                  <td className="text-right whitespace-nowrap">
                    {String(row.values.period ?? "")}
                  </td>
                )}
                <td className="text-right whitespace-nowrap">
                  {row.values.unit === "weeks"
                    ? t("weeks", { value: planningMetric(row) ?? t("missing") })
                    : (planningMetric(row) ?? t(row.withheld ? "hidden" : "missing"))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PlanningCard>
  );
}
