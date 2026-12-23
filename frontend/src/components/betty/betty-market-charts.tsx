"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Sankey,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BettyLegend } from "./betty-charts";
import { marketMetricText } from "./betty-market-panel";

const LINE_COLORS = ["var(--betty-chart-1)", "var(--betty-chart-2)", "var(--betty-chart-3)"];
const TICK = { fontSize: 11, fill: "var(--betty-text-muted)" };
const TOOLTIP = {
  border: "1px solid var(--betty-border-strong)",
  borderRadius: 10,
  background: "var(--betty-surface)",
  color: "var(--betty-text)",
  fontSize: 12,
} as const;
const score = (value: number) => marketMetricText(value, "score");

/** Ratings over time on a fixed scale. A null breaks the line: too few reviews is a gap, not a low. */
export function MarketLines({
  label,
  points,
  series,
  max,
}: {
  label: string;
  points: readonly { label: string; values: readonly (number | null)[] }[];
  series: readonly string[];
  max: number;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <figure role="img" aria-label={label} className="m-0 h-52 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={points.map((point) => ({
              label: point.label,
              ...Object.fromEntries(point.values.map((value, index) => [`s${index}`, value])),
            }))}
            margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="label"
              tick={TICK}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={0}
            />
            <YAxis
              width={40}
              domain={[0, max]}
              ticks={Array.from({ length: max + 1 }, (_, index) => index)}
              interval={0}
              tick={TICK}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip contentStyle={TOOLTIP} formatter={(value) => score(Number(value))} />
            {series.map((name, index) => (
              <Line
                key={name}
                type="monotone"
                dataKey={`s${index}`}
                name={name}
                stroke={LINE_COLORS[index % LINE_COLORS.length]}
                strokeWidth={2}
                dot={{ r: 2.5 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </figure>
      <BettyLegend
        items={series.map((name, index) => ({
          name,
          color: LINE_COLORS[index % LINE_COLORS.length]!,
        }))}
      />
    </div>
  );
}

const FLOW_COLORS = [800, 400, 600, 300, 700, 500].map((shade) => `var(--betty-accent-${shade})`);
const flowColor = (index = 0) => FLOW_COLORS[index % FLOW_COLORS.length];

type NodeProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  payload?: { name?: string; value?: number };
};
function FlowNode({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index,
  payload,
  total,
}: NodeProps & { total: number }) {
  const value = payload?.value ?? 0;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={flowColor(index)} rx={3} />
      <text
        x={x + width + 8}
        y={y + Math.max(height / 2, 10)}
        fill="var(--betty-text)"
        fontSize={11}
        fontWeight={600}
        dominantBaseline="middle"
      >
        {payload?.name}
        <tspan fill="var(--betty-text-muted)" fontWeight={400}>
          {` ${marketMetricText(value, "count")} · ${marketMetricText((value / total) * 100, "percent")}`}
        </tspan>
      </text>
    </g>
  );
}

type LinkProps = Partial<
  Record<
    | "sourceX"
    | "sourceY"
    | "sourceControlX"
    | "targetControlX"
    | "targetX"
    | "targetY"
    | "linkWidth"
    | "index",
    number
  >
>;
function FlowLink({
  sourceX = 0,
  sourceY = 0,
  sourceControlX = 0,
  targetControlX = 0,
  targetX = 0,
  targetY = 0,
  linkWidth = 0,
  index,
}: LinkProps) {
  const half = linkWidth / 2;
  return (
    <path
      d={`M${sourceX},${sourceY - half} C${sourceControlX},${sourceY - half} ${targetControlX},${targetY - half} ${targetX},${targetY - half} L${targetX},${targetY + half} C${targetControlX},${targetY + half} ${sourceControlX},${sourceY + half} ${sourceX},${sourceY + half} Z`}
      fill={flowColor(index)}
      fillOpacity={0.35}
    />
  );
}

/** One direction of movement: every employer against the company, scaled to that direction's total. */
export function MarketSankey({
  label,
  hub,
  entries,
  inbound,
}: {
  label: string;
  hub: string;
  entries: readonly { name: string; count: number }[];
  inbound: boolean;
}) {
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);
  const names = entries.map(({ name }) => ({ name }));
  const nodes = inbound ? [...names, { name: hub }] : [{ name: hub }, ...names];
  const links = entries.map((entry, index) =>
    inbound
      ? { source: index, target: entries.length, value: entry.count }
      : { source: 0, target: index + 1, value: entry.count },
  );
  // Labels sit right of their node, so the last column needs room for its longest one.
  const longest = Math.max(
    ...(inbound ? [hub] : entries.map(({ name }) => name)).map((name) => name.length),
  );
  const right = Math.min(320, Math.max(80, Math.round((longest + 10) * 6.5) + 16));
  return (
    <figure role="img" aria-label={label} className="m-0 grid min-w-0 gap-3">
      <figcaption className="text-xs font-medium text-[var(--betty-text-muted)]">
        {label}
      </figcaption>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <Sankey
            data={{ nodes, links }}
            nodePadding={28}
            nodeWidth={12}
            margin={{ top: 8, right, bottom: 20, left: 8 }}
            node={<FlowNode total={total} />}
            link={<FlowLink />}
          >
            <Tooltip contentStyle={TOOLTIP} />
          </Sankey>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
