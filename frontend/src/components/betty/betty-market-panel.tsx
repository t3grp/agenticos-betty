"use client";
import { useTranslations } from "next-intl";
import { marketNumber, marketWithheld, type MarketRow } from "@/lib/betty/market";
import { isRemainder } from "@/lib/betty/market-labels";
import type { MarketMetric, MarketPanel } from "@/lib/betty/market-panels";
import { BettyBarList } from "./betty-charts";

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

export function BettyMarketPanel({
  panel,
  rows,
  withheld = false,
}: {
  panel: MarketPanel;
  rows: MarketRow[];
  /** The panel's slice may not be read, so its gap is a policy and not missing data. */
  withheld?: boolean;
}) {
  const t = useTranslations("betty.market");
  const policy = useTranslations("betty.state")("withheld");
  const title = t(`panels.${panel.id}`);
  const first = panel.metrics[0]!;
  const label = (row: MarketRow) =>
    row.values._pooled === true
      ? t("pooled")
      : panel.labels
          .map((field) => String(row.values[field] ?? ""))
          .filter(Boolean)
          .join(" · ") || t("unavailable");
  const isLast = (row: MarketRow) =>
    row.values._pooled === true || isRemainder(String(row.values[panel.labels[0] ?? ""] ?? ""));
  const points = rows.flatMap((row) => {
    const value = marketMetricNumber(row, first);
    return value === null ? [] : [{ row, value, last: isLast(row) }];
  });
  if (!panel.ordered) points.sort((a, b) => Number(a.last) - Number(b.last) || b.value - a.value);
  return (
    <article className="betty-panel">
      <h2 className="mb-4 font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--betty-text-muted)]">
          {withheld ? policy : t("unavailable")}
        </p>
      ) : (
        <>
          {points.length > 1 && (
            <div className="mb-5" aria-hidden="true">
              <BettyBarList
                label={title}
                limit={12}
                max={first.unit === "percent" ? 100 : undefined}
                format={(value) => marketMetricText(value, first.unit)}
                items={points.map(({ row, value, last }) => ({
                  key: row.key,
                  label: label(row),
                  value,
                  accent: false,
                  neutral: last,
                }))}
              />
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="betty-table">
              <caption className="sr-only">{title}</caption>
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
                          {!measured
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
