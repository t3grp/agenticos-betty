"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/** Betty-next's series order: purple, grey, then the purple ramp. */
const BETTY_CHART_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--betty-chart-${n})`);
const INK = "var(--betty-chart-ink)";
const INK_TINT = "color-mix(in srgb, var(--betty-chart-ink) 14%, transparent)";
const ACCENT_TINT = "color-mix(in srgb, var(--betty-chart-1) 14%, transparent)";
/** Source: chart-parts.tsx. Motion is off because figures visible on arrival never animate. */
const TOOLTIP = {
  border: "1px solid var(--betty-border-strong)",
  borderRadius: 10,
  background: "color-mix(in srgb, var(--betty-surface) 90%, transparent)",
  color: "var(--betty-text)",
  fontSize: 12,
  lineHeight: "16px",
  padding: "8px 12px",
} as const;

export type BettyBarItem = {
  key: string;
  label: string;
  value: number;
  /** Shown instead of the formatted value; the bar still scales by `value`. */
  text?: ReactNode;
  accent?: boolean;
};

/**
 * Ranked bars with the label and value inside a soft tint (betty-next's BarListCard).
 * Rows keep the caller's order, and rows after `limit` wait behind "Show all".
 */
export function BettyBarList({
  items,
  max,
  format,
  limit = 5,
  label,
}: {
  items: readonly BettyBarItem[];
  max?: number;
  format: (value: number) => string;
  limit?: number;
  label: string;
}) {
  const t = useTranslations("betty.chart");
  const [open, setOpen] = useState(false);
  const top = max ?? Math.max(1, ...items.map((item) => Math.abs(item.value)));
  const shown = open ? items : items.slice(0, limit);
  return (
    <div className="grid grid-cols-1 gap-2">
      <ul aria-label={label} className="grid grid-cols-1 gap-1">
        {shown.map((item) => (
          <li
            key={item.key}
            className="relative flex min-h-9 items-center justify-between gap-3 rounded-[8px] px-2.5 text-sm"
          >
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 rounded-[8px]"
              style={{
                width: `${Math.min(100, (Math.abs(item.value) / top) * 100)}%`,
                background: item.accent === false ? INK_TINT : ACCENT_TINT,
              }}
            />
            <span className="relative min-w-0 truncate" title={item.label}>
              {item.label}
            </span>
            <span className="relative shrink-0 font-medium tabular-nums">
              {item.text ?? format(item.value)}
            </span>
          </li>
        ))}
      </ul>
      {items.length > limit ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="inline-flex min-h-7 items-center gap-1 justify-self-center rounded-full border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-2.5 text-xs font-medium text-[var(--betty-text-muted)] pointer-coarse:min-h-11"
        >
          {open ? t("showLess") : t("showAll", { count: items.length })}
          {open ? (
            <ChevronUp aria-hidden="true" size={14} />
          ) : (
            <ChevronDown aria-hidden="true" size={14} />
          )}
        </button>
      ) : null}
    </div>
  );
}

export type BettySeries = { key: string; name: string; color?: string };

/**
 * Grouped or stacked bars. `columns` stands them up; otherwise categories read down the side.
 * A null value draws no bar. Every chart needs its figures in text too: pass `label`, and show a table
 * beside it or put the values in the panel.
 */
export function BettyBars({
  label,
  rows,
  series,
  format,
  columns = false,
  stacked = false,
  max,
  height,
}: {
  label: string;
  rows: readonly ({ label: string } & Record<string, string | number | null>)[];
  series: readonly BettySeries[];
  format: (value: number) => string;
  columns?: boolean;
  stacked?: boolean;
  max?: number;
  height?: number;
}) {
  const size =
    height ??
    (columns ? 256 : Math.max(160, rows.length * ((stacked ? 1 : series.length) * 24 + 14) + 40));
  const tick = { fontSize: 11, fill: "var(--betty-text-muted)" };
  const domain: [number, number | "auto"] = [0, max ?? "auto"];
  return (
    <figure role="img" aria-label={label} className="m-0 min-w-0" style={{ height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={[...rows]}
          layout={columns ? "horizontal" : "vertical"}
          margin={{ top: 4, right: 12, bottom: 0, left: 0 }}
          barCategoryGap="24%"
        >
          <CartesianGrid vertical={!columns} horizontal={columns} />
          {columns ? (
            <>
              <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} />
              <YAxis
                domain={domain}
                tick={tick}
                tickFormatter={format}
                tickLine={false}
                axisLine={false}
                width={48}
              />
            </>
          ) : (
            <>
              <XAxis
                type="number"
                domain={domain}
                tick={tick}
                tickFormatter={format}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                tick={tick}
                tickLine={false}
                axisLine={false}
                width={132}
              />
            </>
          )}
          <Tooltip
            contentStyle={TOOLTIP}
            cursor={{ fill: "color-mix(in srgb, var(--betty-text) 4%, transparent)" }}
            formatter={(value) => format(Number(value))}
          />
          {series.length > 1 ? (
            <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
          ) : null}
          {series.map((item, index) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              name={item.name}
              stackId={stacked ? "stack" : undefined}
              fill={
                item.color ??
                (series.length === 1 ? INK : BETTY_CHART_COLORS[index % BETTY_CHART_COLORS.length])
              }
              radius={stacked ? 0 : 4}
              maxBarSize={columns ? 36 : 22}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** A share of a whole: ring, centre total, and a legend that carries every figure as text. */
export function BettyDonut({
  label,
  items,
  format,
  centre,
}: {
  label: string;
  items: readonly { key: string; label: string; value: number }[];
  format: (value: number) => string;
  centre?: { value: string; caption: string };
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const color = (index: number) => BETTY_CHART_COLORS[index % BETTY_CHART_COLORS.length];
  return (
    <div className="flex flex-wrap items-center gap-6">
      <figure role="img" aria-label={label} className="relative m-0 size-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={[...items]}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={1}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {items.map((item, index) => (
                <Cell key={item.key} fill={color(index)} />
              ))}
            </Pie>
            <Tooltip contentStyle={TOOLTIP} formatter={(value) => format(Number(value))} />
          </PieChart>
        </ResponsiveContainer>
        {centre ? (
          <figcaption className="pointer-events-none absolute inset-0 grid place-content-center text-center">
            <span className="text-xl font-semibold tabular-nums">{centre.value}</span>
            <span className="text-xs text-[var(--betty-text-muted)]">{centre.caption}</span>
          </figcaption>
        ) : null}
      </figure>
      <ul className="grid min-w-0 flex-1 basis-48 gap-2 text-sm">
        {items.map((item, index) => (
          <li key={item.key} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ background: color(index) }}
              />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {format(item.value)}
              <span className="ml-2 text-[var(--betty-text-muted)]">
                {total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : null}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One framed strip of figures with hairline dividers (betty-next's WorkspaceMetrics). */
export function BettyMetrics({
  items,
}: {
  items: readonly { key: string; label: string; value: ReactNode; detail?: ReactNode }[];
}) {
  return (
    <dl className="betty-metrics">
      {items.map((item) => (
        <div key={item.key}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.detail ? <dd>{item.detail}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
