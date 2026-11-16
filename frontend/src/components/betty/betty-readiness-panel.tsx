"use client";

import { useTranslations } from "next-intl";
import { readinessNumber, readinessWithheld, type ReadinessRow } from "@/lib/betty/readiness";
import type { ReadinessPanel } from "@/lib/betty/readiness-panels";
import { BettyReadinessChart } from "./betty-readiness-chart";
import { BettyReadinessCalendar } from "./betty-readiness-calendar";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const scores = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function BettyReadinessPanel({
  panel,
  rows,
}: {
  panel: ReadinessPanel;
  rows: ReadinessRow[];
}) {
  const t = useTranslations("betty.readiness");
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="mb-4 font-semibold">{t(`panels.${panel.id}`)}</h2>
      {panel.id === "calendar" && <BettyReadinessCalendar rows={rows} />}
      {(panel.id === "radar" || panel.id === "decision" || panel.id === "pressure") && (
        <BettyReadinessChart rows={rows} radar={panel.id === "radar"} />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t(`panels.${panel.id}`)}</caption>
          <thead>
            <tr>
              <th scope="col" className="pb-3 text-left">
                {t("category")}
              </th>
              {panel.metrics.map((metric) => (
                <th key={metric.field} scope="col" className="pb-3 pl-4 text-right">
                  {t(`fields.${metric.field}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-[var(--betty-border)]">
                <th scope="row" className="py-3 pr-4 text-left font-normal">
                  {panel.labels
                    .map((field) => String(row.values[field] ?? ""))
                    .filter(Boolean)
                    .join(" · ") || t("unavailable")}
                </th>
                {panel.metrics.map((metric) => {
                  const numeric = readinessNumber(row, metric.field);
                  const hidden = readinessWithheld(row, metric.field);
                  const value =
                    numeric !== null &&
                    (metric.unit !== "count" || numeric >= 5) &&
                    !(row.values._pooled === true && metric.unit !== "count")
                      ? numeric
                      : null;
                  const text =
                    metric.unit === "text" && !hidden && row.values._pooled !== true
                      ? String(row.values[metric.field] ?? t("missing"))
                      : value === null
                        ? t(hidden ? "hidden" : metric.unit === "score" ? "notMeasured" : "missing")
                        : metric.unit === "count"
                          ? counts.format(value)
                          : metric.unit === "score"
                            ? `${decimals.format(value)}/100`
                            : metric.unit === "percent"
                              ? `${scores.format(value)}%`
                              : decimals.format(value);
                  return (
                    <td key={metric.field} className="py-3 pl-4 text-right tabular-nums">
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
