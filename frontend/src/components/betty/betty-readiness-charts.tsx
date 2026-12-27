"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import {
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import type { CapabilityGap, ReadinessPoint } from "@/lib/betty/readiness-view";
import { BettyFigureTable } from "./betty-charts";

const MUTED = "text-[var(--betty-text-muted)]";
const HUES = [
  "var(--betty-chart-1)",
  "var(--betty-accent-950)",
  "var(--betty-accent-300)",
  "var(--betty-accent-700)",
  "var(--betty-accent-200)",
];
/** Neighbouring decisions take hues two steps apart, so light and dark alternate. */
const GROUP_HUES = [HUES[0], HUES[1], HUES[4], HUES[3], "var(--betty-accent-400)"];
const outline = (color: string | undefined) =>
  // i18n-exempt: CSS color interpolation, not visible copy.
  `color-mix(in srgb, ${color} 85%, black)`;
const AXIS_TICK = { fontSize: 12, fill: "var(--betty-text-muted)" };
export const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** Round axis ticks from zero, as betty-next's niceTicks. */
export function niceTicks(max: number, count: number): number[] {
  const raw = Math.max(max, 1) / (count - 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5].find((nice) => raw / power <= nice) ?? 10) * power;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, index) => index * step);
}

function Swatch({ color }: { color: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className="size-3 shrink-0 rounded-[4px]"
      style={{ background: color }}
    />
  );
}

/** Label over value, two or three to a row, under a chart that cannot print its own figures. */
function ChartTiles({
  items,
  columns,
}: {
  items: readonly { label: string; value: ReactNode; color?: string }[];
  columns: string;
}) {
  return (
    <ul className={cn("mt-3 grid grid-cols-2 gap-x-3 gap-y-5", columns)}>
      {items.map(({ label, value, color }) => (
        <li key={label} className="grid min-w-0 gap-px text-sm">
          <span className={cn("flex min-w-0 items-center gap-1.5", MUTED)}>
            {color ? <Swatch color={color} /> : null}
            <span className="truncate" title={label}>
              {label}
            </span>
          </span>
          <span className="font-medium tabular-nums">{value}</span>
        </li>
      ))}
    </ul>
  );
}

export type PairedMeasure = {
  key: string;
  label: string;
  values: readonly { name: string; value: number | null; hidden: boolean }[];
};

/**
 * Two measures per capability on that capability's own scale, because postings and people share no
 * axis: the figures are printed and the bars only show which side is larger.
 */
export function PairedMeasures({ items }: { items: readonly PairedMeasure[] }) {
  const t = useTranslations("betty.readiness");
  const color = (index: number) => (index ? "var(--betty-chart-2)" : "var(--betty-chart-1)");
  return (
    <div className="grid gap-3">
      <ul className="grid min-w-0 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => {
          const top = Math.max(1, ...item.values.map(({ value }) => value ?? 0));
          return (
            <li
              key={item.key}
              className="flex min-w-0 flex-col gap-2 border-t border-[var(--betty-border)] pt-3"
            >
              <span className="truncate text-[13px] font-semibold">{item.label}</span>
              {item.values.map(({ name, value, hidden }, index) => (
                <div key={name} className="flex min-w-0 flex-col gap-1">
                  <div className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className={cn("min-w-0 text-xs", MUTED)}>{name}</span>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums">
                      {value === null
                        ? t(hidden ? "hidden" : "notMeasured")
                        : value.toLocaleString("en-US")}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className="h-2 overflow-hidden rounded-full bg-[var(--betty-chart-track)]"
                  >
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${((value ?? 0) / top) * 100}%`, background: color(index) }}
                    />
                  </span>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <ul aria-hidden="true" className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", MUTED)}>
        {items[0]?.values.map(({ name }, index) => (
          <li key={name} className="flex items-center gap-1.5">
            <Swatch color={color(index)} />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Dots on two measures, coloured by group and sized by a third. Hover or click names a dot. Dots take
 * no focus, so a chart without a table beside it passes `rowHeader` to list every dot in text.
 */
export function ReadinessBubbles({
  title,
  points,
  xLabel,
  yLabel,
  sizeLabel,
  formatX,
  formatY,
  headline,
  rowHeader,
}: {
  title: string;
  points: readonly ReadinessPoint[];
  xLabel: string;
  yLabel: string;
  sizeLabel: string;
  formatX: (value: number) => string;
  formatY: (value: number) => string;
  /** The average to print while no dot is active; charts without one show the title only. */
  headline?: { value: string; caption: string };
  /** What the dots are. Adds a visually hidden table of every dot under that heading. */
  rowHeader?: string;
}) {
  const t = useTranslations("betty.readiness.chart");
  const tReadiness = useTranslations("betty.readiness");
  const [active, setActive] = useState<ReadinessPoint | null>(null);
  const groups = [...new Set(points.map((point) => point.group))];
  const xTicks = niceTicks(Math.max(...points.map((point) => point.x)), 5);
  const yTicks = niceTicks(Math.max(...points.map((point) => point.y)), 4);
  return (
    <div className="grid min-w-0 gap-4">
      <div>
        <p className={cn("truncate text-sm font-medium", MUTED)}>
          {active
            ? `${active.label}${active.z === null ? "" : ` · ${sizeLabel} ${oneDecimal.format(active.z)}`}`
            : title}
        </p>
        {headline ? (
          <p className="text-2xl font-medium tabular-nums">
            {active ? formatY(active.y) : headline.value}
          </p>
        ) : null}
      </div>
      <p className={cn("text-xs font-medium", MUTED)}>{t("up", { axis: yLabel })}</p>
      <figure
        role="img"
        aria-label={t("points", { title, count: points.length })}
        className="m-0 h-[196px]"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart
            margin={{ top: 16, right: 16, bottom: 0, left: 0 }}
            onMouseLeave={() => setActive(null)}
          >
            <CartesianGrid />
            <XAxis
              type="number"
              dataKey="x"
              ticks={xTicks}
              domain={[0, xTicks.at(-1)!]}
              padding={{ left: 12, right: 12 }}
              tick={AXIS_TICK}
              tickMargin={12}
              tickFormatter={formatX}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              type="number"
              dataKey="y"
              ticks={yTicks}
              domain={[0, yTicks.at(-1)!]}
              padding={{ top: 12, bottom: 12 }}
              width={48}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
            />
            <ZAxis
              type="number"
              dataKey="z"
              domain={[0, Math.max(1, ...points.map((point) => point.z ?? 0))]}
              range={[90, 620]}
            />
            <Tooltip content={() => null} cursor={false} />
            {groups.map((group, index) => (
              <Scatter
                key={group}
                name={group}
                data={points.filter((point) => point.group === group)}
                fill={GROUP_HUES[index % GROUP_HUES.length]}
                fillOpacity={0.85}
                stroke={outline(GROUP_HUES[index % GROUP_HUES.length])}
                strokeWidth={1.5}
                isAnimationActive={false}
                onMouseEnter={(dot) => setActive(dot.payload as ReadinessPoint)}
                onClick={(dot) => setActive(dot.payload as ReadinessPoint)}
              />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </figure>
      <div
        className={cn("flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs font-medium", MUTED)}
      >
        <span>{t("size", { measure: sizeLabel })}</span>
        <span className="ml-auto">{t("right", { axis: xLabel })}</span>
      </div>
      {headline ? (
        <ChartTiles
          columns=""
          items={[{ label: headline.caption, value: headline.value, color: GROUP_HUES[0] }]}
        />
      ) : (
        <ul className={cn("flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm", MUTED)}>
          {groups.map((group, index) => (
            <li key={group} className="flex items-center gap-1.5">
              <Swatch color={GROUP_HUES[index % GROUP_HUES.length]} />
              {group}
            </li>
          ))}
        </ul>
      )}
      {rowHeader ? (
        <BettyFigureTable
          label={title}
          columns={[rowHeader, xLabel, yLabel, sizeLabel]}
          rows={points.map((point) => [
            point.label,
            formatX(point.x),
            formatY(point.y),
            point.z === null
              ? tReadiness(point.sizeHidden ? "hidden" : "notMeasured")
              : oneDecimal.format(point.z),
          ])}
        />
      ) : null}
    </div>
  );
}

/** A funnel whose stages narrow with their value, with every figure printed below. */
export function ReadinessFunnel({
  title,
  stages,
}: {
  title: string;
  stages: readonly { label: string; value: number }[];
}) {
  const [active, setActive] = useState<number | null>(null);
  const top = Math.max(1, stages[0]?.value ?? 0);
  const color = (index: number) => HUES[index % HUES.length];
  const shown = stages[active ?? 0];
  const edge = (value: number, band: number) => (160 - 136 * (value / top)) / 2 - band;
  const path = (index: number, band: number) => {
    const from = edge(stages[index]!.value, band);
    const to = edge((stages[index + 1] ?? stages[index])!.value, band);
    return `M0 ${from} H44 C70 ${from} 70 ${to} 100 ${to} L100 ${160 - to} C70 ${160 - to} 70 ${160 - from} 44 ${160 - from} H0 Z`;
  };
  return (
    <div className="grid min-w-0 gap-4">
      <div>
        <p className={cn("truncate text-sm font-medium", MUTED)}>
          {active === null ? title : shown?.label}
        </p>
        <p className="text-2xl font-medium tabular-nums">{oneDecimal.format(shown?.value ?? 0)}</p>
      </div>
      <div className="flex h-24 gap-0.5 sm:h-40">
        {stages.map((stage, index) => {
          const share = `${((stage.value / top) * 100).toFixed(1)}%`;
          return (
            <button
              key={stage.label}
              type="button"
              aria-label={`${stage.label}: ${oneDecimal.format(stage.value)}, ${share}`}
              onMouseEnter={() => setActive(index)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
              className={cn(
                "relative min-w-0 flex-1 rounded-[8px]",
                active !== null && active !== index && "opacity-30",
              )}
            >
              <svg
                aria-hidden="true"
                className="h-full w-full overflow-visible"
                viewBox="0 0 100 160"
                preserveAspectRatio="none"
              >
                {[
                  [12, 0.1],
                  [6, 0.18],
                  [0, 1],
                ].map(([band, opacity]) => (
                  <path
                    key={band}
                    d={path(index, band!)}
                    fill={color(index)}
                    fillOpacity={opacity}
                  />
                ))}
              </svg>
              <span className="absolute inset-0 grid place-items-center">
                <span className="rounded-full bg-[var(--betty-surface)] px-1.5 py-0.5 text-xs font-medium">
                  {share}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <ChartTiles
        columns="sm:grid-cols-5"
        items={stages.map((stage, index) => ({
          label: stage.label,
          value: oneDecimal.format(stage.value),
          color: color(index),
        }))}
      />
    </div>
  );
}

/** Splits a spoke label at a space, so long names stay inside the card. */
function SpokeLabel({
  x = 0,
  y = 0,
  textAnchor,
  payload,
  limit,
}: {
  limit: number;
  x?: number | string;
  y?: number | string;
  textAnchor?: "start" | "middle" | "end" | "inherit";
  payload?: { value?: string };
}) {
  const words = (payload?.value ?? "").split(" ");
  const half = Math.ceil(words.length / 2);
  const lines =
    words.length > 1 && words.join(" ").length > limit
      ? [words.slice(0, half).join(" "), words.slice(half).join(" ")]
      : [words.join(" ")];
  return (
    <text
      x={x}
      y={y}
      textAnchor={textAnchor}
      dominantBaseline="middle"
      fontSize={12}
      fontWeight={500}
      fill="var(--betty-text-muted)"
    >
      {lines.map((line, index) => (
        <tspan key={line} x={x} dy={index ? 14 : -((lines.length - 1) * 14) / 2}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

/** Current against target on one 0 to 100 web. Fewer than three spokes draw no shape. */
export function ReadinessRadar({ gaps }: { gaps: readonly CapabilityGap[] }) {
  const t = useTranslations("betty.readiness");
  const [narrow, setNarrow] = useState(false);
  const series = [
    { key: "target", name: t("target"), color: "var(--betty-chart-2)" },
    { key: "current", name: t("current"), color: "var(--betty-chart-1)" },
  ];
  return (
    <div>
      <p className={cn("text-sm font-medium", MUTED)}>{t("chart.radarTitle")}</p>
      {gaps.length >= 3 ? (
        <figure role="img" aria-label={t("panels.radar")} className="m-0 mt-4 h-[231px]">
          <ResponsiveContainer
            width="100%"
            height="100%"
            onResize={(width) => setNarrow(width > 0 && width < 420)}
          >
            <RadarChart data={[...gaps]} outerRadius={narrow ? "52%" : "72%"}>
              <PolarGrid stroke="var(--betty-text)" strokeOpacity={0.18} />
              <PolarAngleAxis
                dataKey="label"
                tick={<SpokeLabel limit={narrow ? 11 : 22} />}
                tickLine={false}
              />
              <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
              <Tooltip />
              {series.map(({ key, name, color }) => (
                <Radar
                  key={key}
                  dataKey={key}
                  name={name}
                  stroke={color}
                  strokeWidth={1.5}
                  fill={color}
                  fillOpacity={0.28}
                  isAnimationActive={false}
                />
              ))}
            </RadarChart>
          </ResponsiveContainer>
        </figure>
      ) : null}
      <ChartTiles
        columns="sm:grid-cols-3"
        items={gaps.map((gap) => ({
          label: gap.label,
          value: (
            <>
              {oneDecimal.format(gap.current ?? 0)}
              <span className="sr-only">
                {` (${t("target")}: ${oneDecimal.format(gap.target)})`}
              </span>
            </>
          ),
        }))}
      />
    </div>
  );
}

type TileProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  value?: number;
  color?: string;
  ink?: string;
};
function PeerTile({ x = 0, y = 0, width = 0, height = 0, name, value, color, ink }: TileProps) {
  if (width <= 0 || height <= 0) return null;
  const room = Math.floor((width - 12) / 6.1);
  const text = name && name.length > room ? `${name.slice(0, Math.max(0, room - 1))}…` : name;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={color}
        stroke="var(--betty-surface)"
        strokeWidth={2}
      >
        <title>{`${name}: ${value}`}</title>
      </rect>
      {width > 54 && height > 26 ? (
        <>
          <text x={x + 8} y={y + 18} fill={ink} fontSize={12} fontWeight={600}>
            {text}
          </text>
          {height > 40 ? (
            <text x={x + 8} y={y + 34} fill={ink} fontSize={11}>
              {value}
            </text>
          ) : null}
        </>
      ) : null}
    </g>
  );
}

/** Mapped people by market and capability; the selected market keeps the brand hue. */
export function PeerTreemap({
  label,
  leaves,
  countries,
  columns,
}: {
  label: string;
  leaves: readonly { country: string; label: string; value: number }[];
  countries: readonly string[];
  /** Headings of the hidden table: market and capability, then people. */
  columns: readonly [string, string];
}) {
  const name = (leaf: (typeof leaves)[number]) => `${leaf.country} · ${leaf.label}`;
  return (
    <div className="min-w-0">
      <figure role="img" aria-label={label} className="m-0 h-80">
        <ResponsiveContainer width="100%" height="100%">
          <Treemap
            data={leaves.map((leaf) => {
              const index = countries.indexOf(leaf.country);
              return {
                name: name(leaf),
                value: leaf.value,
                color: HUES[index % HUES.length],
                ink: index === 2 ? "var(--betty-accent-950)" : "#ffffff",
              };
            })}
            dataKey="value"
            nameKey="name"
            isAnimationActive={false}
            content={<PeerTile />}
          />
        </ResponsiveContainer>
      </figure>
      <BettyFigureTable
        label={label}
        columns={columns}
        rows={leaves.map((leaf) => [name(leaf), leaf.value.toLocaleString("en-US")])}
      />
    </div>
  );
}
