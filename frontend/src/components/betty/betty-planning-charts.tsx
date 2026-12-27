"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import type { Lever } from "@/lib/betty/planning";
import type { PlanningFigure, SeriesRow } from "@/lib/betty/planning-views";
import { BettyBars, type BettySeries } from "./betty-charts";

/** A lever keeps its colour on every planning chart. */
export const LEVER_COLORS: Record<Lever, string> = {
  build: "var(--betty-accent-950)",
  buy: "var(--betty-accent-700)",
  borrow: "var(--betty-accent-500)",
  rent: "var(--betty-accent-300)",
  bot: "var(--betty-chart-2)",
};

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export const formatCount = (value: number) => COUNT.format(value);
export const formatShare = (value: number) => `${value.toFixed(1)}%`;

/**
 * Grouped or stacked bars. The figures are also a table for screen readers, and a withheld
 * bar is named under the chart, so a gap is never read as zero.
 */
export function PlanningBars<Key extends string>({
  label,
  rows,
  series,
  format,
  height,
  stacked,
  max,
}: {
  label: string;
  rows: readonly SeriesRow<Key>[];
  series: readonly (BettySeries & { key: Key })[];
  format: (value: number) => string;
  height?: number;
  stacked?: boolean;
  max?: number;
}) {
  const t = useTranslations("betty.planning");
  const text = (figure: PlanningFigure) =>
    figure.value === null ? t(figure.withheld ? "hidden" : "missing") : format(figure.value);
  const withheld = rows.flatMap((row) =>
    series
      .filter((item) => row.values[item.key].withheld)
      .map((item) => t("seriesOf", { label: row.label, series: item.name })),
  );
  const plotted = rows.filter((row) => series.some((item) => row.values[item.key].value !== null));
  return (
    <div className="grid min-w-0 gap-3">
      {plotted.length > 0 && (
        <BettyBars
          label={label}
          format={format}
          height={height}
          stacked={stacked}
          max={max}
          series={series}
          gap={plotted.length === 1 ? undefined : "11%"}
          labelWidth={Math.min(
            170,
            Math.max(64, ...plotted.map((row) => row.label.length * 7 + 16)),
          )}
          rows={plotted.map((row) => ({
            label: row.label,
            ...Object.fromEntries(series.map((item) => [item.key, row.values[item.key].value])),
          }))}
        />
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{t("category")}</th>
            {series.map((item) => (
              <th key={item.key} scope="col">
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {series.map((item) => (
                <td key={item.key}>{text(row.values[item.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {withheld.length > 0 && (
        <PlanningNote>{t("withheldList", { list: withheld.join(", ") })}</PlanningNote>
      )}
    </div>
  );
}

export function PlanningNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-[var(--betty-text-muted)]">{children}</p>;
}

const SPLIT_COLORS = [
  "var(--betty-chart-1)",
  "var(--betty-chart-3)",
  "var(--betty-chart-4)",
  "var(--betty-accent-700)",
  "var(--betty-chart-5)",
  "var(--betty-chart-2)",
];

/** A split that is already in percent: ring above, one line per part below. */
export function PlanningSplit({
  label,
  items,
}: {
  label: string;
  items: readonly { key: string; label: string; value: number }[];
}) {
  return (
    <div className="grid min-w-0 gap-6">
      <figure aria-hidden="true" className="m-0 h-48">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={[...items]}
              dataKey="value"
              nameKey="label"
              innerRadius="72%"
              outerRadius="100%"
              paddingAngle={2}
              stroke="none"
              isAnimationActive={false}
            >
              {items.map((item, index) => (
                <Cell key={item.key} fill={SPLIT_COLORS[index % SPLIT_COLORS.length]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </figure>
      <ul aria-label={label} className="text-[13px] text-[var(--betty-text-muted)]">
        {items.map((item, index) => (
          <li
            key={item.key}
            className="flex min-h-9 items-center gap-2.5 border-b border-[var(--betty-border)] last:border-b-0"
          >
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: SPLIT_COLORS[index % SPLIT_COLORS.length] }}
            />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <span className="text-[var(--betty-text)] tabular-nums">{formatShare(item.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
