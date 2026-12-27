"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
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

import { isRemainderCategory } from "@/lib/betty/landscape-supplements";

export type ChartUnit = "count" | "percent" | "ratio";
/** A null value is withheld or missing: `text` says which, and nothing is drawn for it. */
export type ChartItem = {
  label: string;
  value: number | null;
  text?: string;
  /** Shown in place of the formatted value. */
  figure?: string;
  color?: string;
};

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const fixed = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const MUTED = "var(--betty-text-muted)";
const TOOLTIP = {
  border: "1px solid var(--betty-border-strong)",
  borderRadius: 10,
  background: "color-mix(in srgb, var(--betty-surface) 90%, transparent)",
  color: "var(--betty-text)",
  fontSize: 12,
  lineHeight: "16px",
  padding: "8px 12px",
} as const;

/** One unit for every figure in a chart; a ratio keeps its decimals only when one row needs them. */
export function unitFormat(unit: ChartUnit, whole = false) {
  return (value: number) =>
    unit === "percent"
      ? `${whole ? counts.format(value) : fixed.format(value)}%`
      : unit === "ratio"
        ? `1 : ${whole ? counts.format(value) : fixed.format(value)}`
        : counts.format(value);
}

/**
 * Betty-next's BoardRanked: the label sits inside a soft bar with its figure at the end.
 * Rows run from the largest down, remainder buckets come last, and withheld rows keep
 * their label and say why there is no figure.
 */
export function RankedBars({
  title,
  showTitle = false,
  rows,
  unit,
  metricLabel,
  max,
  limit = 8,
  sort = true,
  color,
  highlight,
  reference,
}: {
  title: string;
  showTitle?: boolean;
  rows: readonly ChartItem[];
  unit: ChartUnit;
  metricLabel: string;
  max?: number;
  limit?: number;
  sort?: boolean;
  /** Fill for every row; without it the rows are ink. */
  color?: string;
  /** The label of the one row that takes the accent. */
  highlight?: string;
  reference?: number;
}) {
  const t = useTranslations("betty.chart");
  const [open, setOpen] = useState(false);
  const visible = rows.flatMap((row) => (row.value === null ? [] : [row.value]));
  const format = unitFormat(unit, visible.every(Number.isInteger));
  const scale = max ?? Math.max(1, reference ?? 0, ...visible);
  const rank = (row: ChartItem) =>
    row.value === null ? 2 : isRemainderCategory(row.label) ? 1 : 0;
  const ordered = [...rows].sort(
    (a, b) => rank(a) - rank(b) || (sort ? (b.value ?? 0) - (a.value ?? 0) : 0),
  );
  const shown = open ? ordered : ordered.slice(0, limit);
  return (
    <section aria-label={title} className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 pt-3 pb-2">
        {showTitle ? (
          <h3 className="text-sm font-medium text-[var(--betty-text-muted)]">{title}</h3>
        ) : (
          <span />
        )}
        <span className="text-xs font-medium tracking-[0.15px] text-[var(--betty-text-faint)]">
          {metricLabel}
        </span>
      </div>
      <div className={`relative -mx-2 -mb-1 ${showTitle ? "pt-1" : "pt-3"}`}>
        <div className="relative">
          {reference === undefined ? null : (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-10 border-l-2 border-dashed border-[var(--betty-text-muted)]"
              style={{ left: `${Math.min(100, (reference / scale) * 100)}%` }}
            />
          )}
          <ul aria-label={title} className="grid gap-1">
            {shown.map((row, index) => {
              const tone =
                row.color ??
                (row.label === highlight
                  ? "var(--betty-chart-1)"
                  : isRemainderCategory(row.label)
                    ? "var(--betty-chart-2)"
                    : (color ?? "var(--betty-text)"));
              return (
                <li
                  key={`${row.label}-${index}`}
                  className="relative flex h-9 items-center justify-between gap-3 px-2.5 text-sm pointer-coarse:min-h-11"
                >
                  {row.value === null ? null : (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 rounded-[8px]"
                      style={{
                        width: `${Math.min(100, Math.max(0, (row.value / scale) * 100))}%`,
                        // i18n-exempt: CSS color interpolation, not visible copy.
                        background: `color-mix(in srgb, ${tone} 14%, transparent)`,
                      }}
                    />
                  )}
                  <span className="relative min-w-0 truncate" title={row.label}>
                    {row.label}
                  </span>
                  <span className="relative shrink-0 font-medium tabular-nums">
                    {row.value === null ? row.text : row.figure || format(row.value)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        {ordered.length > limit ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="mx-auto mt-2 flex items-center gap-1 rounded-full border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-2.5 py-1 text-xs font-medium text-[var(--betty-text-muted)] pointer-coarse:min-h-11"
          >
            {open ? t("showLess") : t("showAll", { count: ordered.length })}
            {open ? (
              <ChevronUp aria-hidden="true" size={14} />
            ) : (
              <ChevronDown aria-hidden="true" size={14} />
            )}
          </button>
        ) : null}
      </div>
    </section>
  );
}

export type AxisSeries = {
  name: string;
  values: readonly (number | null)[];
  color?: string;
  /** A target: outlined, so it reads as a reference and not as data. */
  reference?: boolean;
};

const SERIES_COLORS = ["var(--betty-chart-1)", "var(--betty-chart-2)", "var(--betty-chart-3)"];
const CHAR = 7;
const LINE = 14;
/** The most columns one series can show at 390px; more become a list there. */
const PHONE_COLUMNS = 6;

export function wrapLabel(label: string, width: number, most: number): string[] {
  const lines: string[] = [];
  for (const word of label.split(" ").filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= width)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= most) return lines;
  return [...lines.slice(0, most - 1), `${lines[most - 1]}…`];
}

function AxisLabel({
  x = 0,
  y = 0,
  payload,
  width,
  column,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value?: unknown };
  width: number;
  column: boolean;
}) {
  const label = String(payload?.value ?? "");
  const lines = wrapLabel(label, width, column ? 3 : 2);
  const first = column ? 11 : (-(lines.length - 1) * LINE) / 2;
  return (
    <text
      x={x}
      y={y}
      textAnchor={column ? "middle" : "end"}
      dominantBaseline={column ? undefined : "middle"}
      fill={MUTED}
      fontSize={11}
    >
      <title>{label}</title>
      {lines.map((line, index) => (
        <tspan key={index} x={x} dy={index ? LINE : first}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

const HEIGHTS = [192, 224, 256, 288, 320, 384];

/** Betty-next's BoardBars and BoardGroupedBars: bars or columns on an axis, one or more series. */
export function AxisBars({
  title,
  showTitle = false,
  categories,
  series,
  unit,
  columns = false,
  texts,
  metricLabel,
}: {
  title: string;
  showTitle?: boolean;
  categories: readonly string[];
  series: readonly AxisSeries[];
  unit: ChartUnit;
  columns?: boolean;
  /** What a category with a withheld value says, by position. */
  texts?: readonly (string | undefined)[];
  metricLabel: string;
}) {
  const t = useTranslations("betty.chart");
  const [width, setWidth] = useState(300);
  const format = unitFormat(unit);
  const drawn = categories.flatMap((label, index) =>
    series.some((item) => item.values[index] != null) ? [{ label, index }] : [],
  );
  const hidden = categories.flatMap((label, index) =>
    texts?.[index] ? [`${label}: ${texts[index]}`] : [],
  );
  const top = Math.max(0, ...series.flatMap((item) => item.values.map((value) => value ?? 0)));
  const max = unit === "percent" && top >= 60 && top <= 100 ? 100 : undefined;
  const longest = Math.max(0, ...drawn.map(({ label }) => label.length));
  const cap = Math.max(72, Math.min(220, Math.round(width * 0.4)));
  const labels = Math.min(cap, Math.max(72, longest * CHAR + 12));
  const slot = Math.max(4, Math.floor(((width - 60) / Math.max(1, drawn.length) - 4) / CHAR));
  const lines = Math.max(1, ...drawn.map(({ label }) => wrapLabel(label, slot, 3).length));
  const need = drawn.length * (series.length * 24 + 14) + 40;
  const height = columns ? 256 : (HEIGHTS.find((step) => step >= need) ?? 384);
  const tick = { fontSize: 11, fill: MUTED };
  const color = (item: AxisSeries, index: number) =>
    item.color ?? (series.length === 1 ? "var(--betty-chart-ink)" : SERIES_COLORS[index % 3]);
  const phoneList = columns && series.length === 1 && drawn.length > PHONE_COLUMNS;
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-2">
      {showTitle ? (
        <h3 className="text-xs font-medium text-[var(--betty-text-muted)]">{title}</h3>
      ) : null}
      {drawn.length ? (
        <div
          aria-hidden="true"
          className={phoneList ? "hidden md:block" : undefined}
          style={{ height }}
        >
          <ResponsiveContainer width="100%" height="100%" onResize={(next) => setWidth(next)}>
            <BarChart
              data={drawn.map(({ label, index }) => ({
                label,
                ...Object.fromEntries(series.map((item, key) => [`s${key}`, item.values[index]])),
              }))}
              layout={columns ? "horizontal" : "vertical"}
              margin={{ top: 8, right: columns ? 8 : 24, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} />
              {columns ? (
                <XAxis
                  dataKey="label"
                  interval={0}
                  height={lines * LINE + 18}
                  tickMargin={8}
                  tickLine={false}
                  axisLine={false}
                  tick={(props) => <AxisLabel {...props} width={slot} column />}
                />
              ) : (
                <XAxis
                  type="number"
                  domain={max ? [0, max] : undefined}
                  tickCount={Math.max(3, Math.min(6, Math.floor((width - labels - 16) / 80)))}
                  interval={0}
                  tickLine={false}
                  axisLine={false}
                  tick={tick}
                  tickFormatter={format}
                />
              )}
              {columns ? (
                <YAxis
                  width={Math.max(52, format(max ?? top).length * CHAR + 12)}
                  domain={max ? [0, max] : undefined}
                  tickLine={false}
                  axisLine={false}
                  tick={tick}
                  tickFormatter={format}
                />
              ) : (
                <YAxis
                  type="category"
                  dataKey="label"
                  width={labels}
                  interval={0}
                  tickLine={false}
                  axisLine={false}
                  tick={(props) => (
                    <AxisLabel {...props} width={Math.floor((labels - 8) / CHAR)} column={false} />
                  )}
                />
              )}
              <Tooltip
                contentStyle={TOOLTIP}
                cursor={{ fill: "var(--betty-border)", opacity: 0.25 }}
                formatter={(value) => format(Number(value))}
              />
              {series.map((item, index) => (
                <Bar
                  key={item.name}
                  dataKey={`s${index}`}
                  name={item.name}
                  fill={item.reference ? "var(--betty-chart-track)" : color(item, index)}
                  stroke={item.reference ? "var(--betty-chart-2)" : undefined}
                  strokeWidth={item.reference ? 1.5 : undefined}
                  radius={columns ? [4, 4, 0, 0] : [0, 4, 4, 0]}
                  maxBarSize={columns ? 36 : 22}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : null}
      {phoneList ? (
        <div className="md:hidden">
          <RankedBars
            title={title}
            sort={false}
            limit={10}
            unit={unit}
            metricLabel={metricLabel}
            rows={drawn.map(({ label, index }) => ({ label, value: series[0]!.values[index]! }))}
          />
        </div>
      ) : null}
      {series.length > 1 ? (
        <ul
          aria-hidden="true"
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--betty-text-muted)]"
        >
          {series.map((item, index) => (
            <li key={item.name} className="inline-flex items-center gap-1.5">
              <span
                className={`size-2.5 shrink-0 rounded-[4px] ${item.reference ? "border border-[var(--betty-chart-2)]" : ""}`}
                style={item.reference ? undefined : { background: color(item, index) }}
              />
              {item.name}
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="sr-only">
        {drawn.map(({ label, index }) => (
          <li key={index}>
            {`${label}: ${series
              .flatMap((item) => {
                const value = item.values[index];
                if (value == null) return [];
                return [series.length > 1 ? `${item.name} ${format(value)}` : format(value)];
              })
              .concat(texts?.[index] ?? [])
              .join(", ")}`}
          </li>
        ))}
      </ul>
      {hidden.length ? (
        <p className="text-xs text-[var(--betty-text-muted)]">
          {t("withheld", { rows: hidden.join(", ") })}
        </p>
      ) : null}
    </div>
  );
}

const SLICES = ["chart-1", "chart-3", "accent-400", "accent-700", "accent-200", "chart-2"];

/** Part of a whole. One withheld part leaves the ring out, since a ring of the rest would misstate it. */
export function ShareDonut({ title, rows }: { title: string; rows: readonly ChartItem[] }) {
  const format = unitFormat("percent");
  const color = (index: number) => `var(--betty-${SLICES[index % SLICES.length]})`;
  const complete = rows.every((row) => row.value !== null);
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-2">
      {complete ? (
        <div aria-hidden="true" className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={[...rows]}
                dataKey="value"
                nameKey="label"
                innerRadius="58%"
                outerRadius="82%"
                paddingAngle={1.5}
                stroke="var(--betty-surface)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {rows.map((row, index) => (
                  <Cell key={row.label} fill={color(index)} />
                ))}
              </Pie>
              <Tooltip contentStyle={TOOLTIP} formatter={(value) => format(Number(value))} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      ) : null}
      <ul className="grid">
        {rows.map((row, index) => (
          <li
            key={row.label}
            className="flex min-h-9 items-center gap-2.5 border-b border-[var(--betty-border)] py-1.5 text-[13px] leading-[18px] text-[var(--betty-text-muted)] last:border-b-0"
          >
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: color(index) }}
            />
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            <span className="shrink-0 text-[var(--betty-text)] tabular-nums">
              {row.value === null ? row.text : format(row.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
