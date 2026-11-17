"use client";
import { useTranslations } from "next-intl";
import { marketNumber, marketWithheld, type MarketRow } from "@/lib/betty/market";
import type { MarketMetric, MarketPanel } from "@/lib/betty/market-panels";

const countFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const percentFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const decimalFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const scoreFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export function marketMetricText(value: number, unit: MarketMetric["unit"]): string {
  if (unit === "signed") return `${value > 0 ? "+" : ""}${countFormat.format(value)}`;
  if (unit === "percent") return `${percentFormat.format(value)}%`;
  return unit === "count"
    ? countFormat.format(value)
    : unit === "score" || unit === "days"
      ? scoreFormat.format(value)
      : decimalFormat.format(value);
}

export function marketMetricNumber(row: MarketRow, metric: MarketMetric): number | null {
  const value = marketNumber(row, metric.field, metric.unit === "count");
  if (value === null) return null;
  if (metric.percentScale === "ratio" || (metric.percentScale === "rate" && Math.abs(value) <= 1))
    return Math.round(value * 1000) / 10;
  return value;
}

export function BettyMarketPanel({ panel, rows }: { panel: MarketPanel; rows: MarketRow[] }) {
  const t = useTranslations("betty.market");
  const first = panel.metrics[0]!;
  const points = rows.flatMap((row) => {
    const value = marketMetricNumber(row, first);
    return value === null ? [] : [{ row, value }];
  });
  const max =
    first.unit === "percent" ? 100 : Math.max(1, ...points.map(({ value }) => Math.abs(value)));
  const label = (row: MarketRow) =>
    typeof row.values._label_key === "string"
      ? t(row.values._label_key)
      : row.values._pooled === true
        ? t("pooled")
        : panel.labels
            .map((field) =>
              field === "metric_key"
                ? t(`fields.${String(row.values[field])}`)
                : String(row.values[field] ?? ""),
            )
            .filter(Boolean)
            .join(" · ") || t("unavailable");
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="mb-4 font-semibold">{t(`panels.${panel.id}`)}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("unavailable")}</p>
      ) : (
        <>
          {points.length > 1 && (
            <div className="mb-5 space-y-3" aria-hidden="true">
              {points.slice(0, 12).map(({ row, value }) => (
                <div key={row.key}>
                  <div className="mb-1 flex justify-between gap-3 text-xs">
                    <span className="truncate">{label(row)}</span>
                    <span>{marketMetricText(value, first.unit)}</span>
                  </div>
                  <div className="h-2 rounded bg-[var(--betty-border)]">
                    <div
                      className="h-2 rounded bg-[var(--betty-accent-500)]"
                      style={{ width: `${Math.min(100, (Math.abs(value) / max) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t(`panels.${panel.id}`)}</caption>
              <thead>
                <tr>
                  {panel.labels.length > 0 && (
                    <th scope="col" className="pb-3 text-left">
                      {t("category")}
                    </th>
                  )}
                  {panel.metrics.map((metric) => (
                    <th
                      key={metric.field}
                      scope="col"
                      className="pb-3 pl-4 text-right whitespace-nowrap"
                    >
                      {t(`fields.${metric.field}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-t border-[var(--betty-border)]">
                    {panel.labels.length > 0 && (
                      <th scope="row" className="py-3 pr-4 text-left font-normal">
                        {label(row)}
                      </th>
                    )}
                    {panel.metrics.map((metric) => {
                      const value = marketMetricNumber(row, metric);
                      const count = marketNumber(row, "review_count", true);
                      const scoreCount = metric.countField
                        ? marketNumber(row, metric.countField, true)
                        : null;
                      const scoreMeasured =
                        !metric.countField || (scoreCount !== null && scoreCount >= 10);
                      const measured =
                        scoreMeasured &&
                        (metric.unit !== "score" ||
                          !panel.minimumCount ||
                          (count !== null && count >= panel.minimumCount));
                      return (
                        <td
                          key={metric.field}
                          className="py-3 pl-4 text-right whitespace-nowrap tabular-nums"
                        >
                          {metric.unit === "text"
                            ? t(`actions.${String(row.values[metric.field] ?? "unavailable")}`)
                            : !measured
                              ? t("notMeasured")
                              : value === null
                                ? t(marketWithheld(row, metric.field) ? "hidden" : "missing")
                                : metric.unit === "score"
                                  ? t("rating", { value: marketMetricText(value, metric.unit) })
                                  : marketMetricText(value, metric.unit)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </article>
  );
}
