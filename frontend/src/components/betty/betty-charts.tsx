"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
  /** `true` marks the row that matters in purple, `false` is grey, and unset is soft purple. */
  accent?: boolean;
  /** An unknown or pooled remainder: drawn in quiet grey. */
  neutral?: boolean;
};

function barColor({ neutral, accent }: BettyBarItem): string {
  if (neutral) return "color-mix(in srgb, var(--betty-chart-2) 45%, transparent)";
  if (accent === undefined) return "var(--betty-chart-4)";
  return accent ? "var(--betty-chart-lead)" : "var(--betty-chart-2)";
}

/**
 * Ranked bars: the label and value on one line, and a thin bar under them that no text crosses.
 * Rows keep the caller's order, and rows after `limit` wait behind "Show all".
 */
export function BettyBarList({
  items,
  max,
  format,
  limit = 5,
  label,
  title,
  metricLabel,
  reference,
}: {
  items: readonly BettyBarItem[];
  max?: number;
  format: (value: number) => string;
  limit?: number;
  label: string;
  title?: string;
  /** What the figures on the right count. */
  metricLabel?: string;
  /** A dashed marker on the bar scale, such as an overall rating. */
  reference?: { value: number; label: string };
}) {
  const t = useTranslations("betty.chart");
  const [open, setOpen] = useState(false);
  const top = max ?? Math.max(1, ...items.map((item) => Math.abs(item.value)));
  const shown = open ? items : items.slice(0, limit);
  return (
    <div className="grid grid-cols-1">
      {title || metricLabel ? (
        <div className="flex items-baseline justify-between gap-3 pb-3">
          {title ? (
            <h3 className="text-sm font-medium text-[var(--betty-text-muted)]">{title}</h3>
          ) : (
            <span />
          )}
          <span className="text-xs font-medium text-[var(--betty-text-faint)]">{metricLabel}</span>
        </div>
      ) : null}
      <div className="relative">
        {reference ? (
          <span
            aria-hidden="true"
            title={reference.label}
            className="pointer-events-none absolute inset-y-0 z-10 border-l-2 border-dashed border-[var(--betty-text-muted)]"
            style={{ left: `${Math.min(100, (reference.value / top) * 100)}%` }}
          />
        ) : null}
        <ul aria-label={label} className="grid grid-cols-1 gap-3">
          {shown.map((item) => (
            <li
              key={item.key}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-sm"
            >
              <span className="truncate" title={item.label}>
                {item.label}
              </span>
              <span className="font-medium tabular-nums">{item.text ?? format(item.value)}</span>
              {/* An empty track reads as zero, so a row with words for a value draws none. */}
              {item.value === 0 && item.text !== undefined ? null : (
                <span
                  aria-hidden="true"
                  className="col-span-2 h-1.5 overflow-hidden rounded-full bg-[var(--betty-chart-track)]"
                >
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (Math.abs(item.value) / top) * 100)}%`,
                      background: barColor(item),
                    }}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      {items.length > limit ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-3 inline-flex min-h-7 items-center gap-1 justify-self-center rounded-full border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-2.5 text-xs font-medium text-[var(--betty-text-muted)] pointer-coarse:min-h-11"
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

/** Series names under a chart, in series order. */
export function BettyLegend({ items }: { items: readonly { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--betty-text-muted)]">
      {items.map(({ name, color }) => (
        <li key={name} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm"
            style={{ background: color }}
          />
          {name}
        </li>
      ))}
    </ul>
  );
}

const TICK_CHAR = 7;
/** A side label on at most two lines; the full text stays in its title. */
function CategoryTick({
  x = 0,
  y = 0,
  payload,
  chars,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value?: unknown };
  chars: number;
}) {
  const label = String(payload?.value ?? "");
  const lines = label.split(" ").reduce<string[]>((all, word) => {
    const last = all.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= chars)
      return [...all.slice(0, -1), `${last} ${word}`];
    return [...all, word];
  }, []);
  const cut = (line: string, more: boolean) =>
    more || line.length > chars ? `${line.slice(0, chars - 1)}…` : line;
  const shown = lines.slice(0, 2).map((line, index) => cut(line, index === 1 && lines.length > 2));
  return (
    <text x={x} y={y} textAnchor="end" fill="var(--betty-text-muted)" fontSize={11}>
      <title>{label}</title>
      {shown.map((line, index) => (
        <tspan key={index} x={x} dy={index === 0 ? 4 - (shown.length - 1) * 7 : 14}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

export type BettySeries = { key: string; name: string; color?: string };

/**
 * Grouped or stacked bars. `columns` stands them up; otherwise categories read down the side.
 * A null value draws no bar. Every chart needs its figures in text too: show a table beside it, put the
 * values in the panel, or pass `rowHeader` for a visually hidden table.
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
  labelWidth,
  gap,
  rowHeader,
}: {
  label: string;
  rows: readonly ({ label: string } & Record<string, string | number | null>)[];
  series: readonly BettySeries[];
  format: (value: number) => string;
  columns?: boolean;
  stacked?: boolean;
  max?: number;
  height?: number;
  /** Room for the category names beside horizontal bars. */
  labelWidth?: number;
  /** Space on each side of a category's bars. */
  gap?: string;
  /** What the categories are. Adds a visually hidden table of every figure under that heading. */
  rowHeader?: string;
}) {
  const [width, setWidth] = useState(0);
  // Before the first measurement, assume a phone so no label is lost.
  const plot = width || 300;
  const longest = Math.max(0, ...rows.map((row) => row.label.length));
  const seriesColor = (item: BettySeries, index: number) =>
    item.color ??
    (series.length === 1 ? INK : BETTY_CHART_COLORS[index % BETTY_CHART_COLORS.length]!);
  const axis =
    labelWidth ??
    Math.min(
      Math.max(72, longest * TICK_CHAR + 12),
      Math.max(72, Math.min(220, Math.round(plot * 0.4))),
    );
  const tickCount = Math.max(3, Math.min(6, Math.floor((plot - (columns ? 48 : axis) - 16) / 80)));
  const size =
    height ??
    (columns ? 256 : Math.max(160, rows.length * ((stacked ? 1 : series.length) * 24 + 14) + 40));
  const tick = { fontSize: 11, fill: "var(--betty-text-muted)" };
  const negative = rows.some((row) => series.some(({ key }) => Number(row[key] ?? 0) < 0));
  const domain: [number | "auto", number | "auto"] = [negative ? "auto" : 0, max ?? "auto"];
  // A short whole-number scale, such as a rating out of 5, counts in ones.
  const ticks =
    max !== undefined && Number.isInteger(max) && max <= 10
      ? Array.from({ length: max + 1 }, (_, index) => index)
      : undefined;
  return (
    <div className="grid min-w-0 gap-2">
      <figure role="img" aria-label={label} className="m-0 min-w-0" style={{ height: size }}>
        <ResponsiveContainer width="100%" height="100%" onResize={(next) => setWidth(next)}>
          <BarChart
            data={[...rows]}
            layout={columns ? "horizontal" : "vertical"}
            margin={{ top: 8, right: columns ? 8 : 24, bottom: 0, left: 0 }}
            barCategoryGap={gap}
          >
            <CartesianGrid vertical={false} />
            {columns ? (
              <>
                <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} />
                <YAxis
                  domain={domain}
                  ticks={ticks}
                  tickCount={tickCount}
                  tick={tick}
                  tickFormatter={ticks ? String : format}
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
                  ticks={ticks}
                  tickCount={tickCount}
                  tick={tick}
                  tickFormatter={ticks ? String : format}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  tick={(props) => (
                    <CategoryTick {...props} chars={Math.floor((axis - 8) / TICK_CHAR)} />
                  )}
                  tickLine={false}
                  axisLine={false}
                  width={axis}
                  interval={0}
                />
              </>
            )}
            <Tooltip
              contentStyle={TOOLTIP}
              cursor={{ fill: "color-mix(in srgb, var(--betty-text) 4%, transparent)" }}
              formatter={(value) => format(Number(value))}
            />
            {series.map((item, index) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                name={item.name}
                stackId={stacked ? "stack" : undefined}
                fill={seriesColor(item, index)}
                radius={stacked ? 0 : columns ? [4, 4, 0, 0] : [0, 4, 4, 0]}
                maxBarSize={columns ? 36 : 22}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </figure>
      {series.length > 1 ? (
        <BettyLegend
          items={series.map((item, index) => ({
            name: item.name,
            color: seriesColor(item, index),
          }))}
        />
      ) : null}
      {rowHeader ? (
        <BettyFigureTable
          label={label}
          columns={[rowHeader, ...series.map(({ name }) => name)]}
          rows={rows.map((row) => [
            row.label,
            ...series.map(({ key }) => {
              const value = row[key];
              return value == null ? "—" : format(Number(value));
            }),
          ])}
        />
      ) : null}
    </div>
  );
}

/**
 * A chart's figures for screen readers, where no visible table or list holds them. The wrapper is hidden
 * and not the table, because a table keeps its full width and could widen the page.
 */
export function BettyFigureTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>{label}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, ...values], index) => (
            <tr key={index}>
              <th scope="row">{name}</th>
              {values.map((value, column) => (
                <td key={columns[column + 1]}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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

/** Whether a value is words in a figure's place: "Not available" or "Withheld (<5)", not "<5". */
export const isWords = (value: ReactNode) =>
  typeof value === "string" && (!/\d/.test(value) || /\(<\d+\)$/.test(value));

/** One framed strip of figures with hairline dividers (betty-next's WorkspaceMetrics). */
export function BettyMetrics({
  items,
}: {
  items: readonly {
    key: string;
    label: string;
    value: ReactNode;
    detail?: ReactNode;
    status?: ReactNode;
  }[];
}) {
  return (
    <dl className="betty-metrics">
      {items.map((item) => (
        <div key={item.key}>
          <dt>
            {item.label}
            {item.status}
          </dt>
          <dd data-words={isWords(item.value) || undefined}>{item.value}</dd>
          {item.detail ? <dd>{item.detail}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
