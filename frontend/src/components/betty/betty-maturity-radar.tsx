"use client";

import { useState } from "react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";

import { wrapLabel } from "./betty-exec-charts";

function SpokeLabel({
  x = 0,
  y = 0,
  textAnchor,
  payload,
  width,
}: {
  x?: number | string;
  y?: number | string;
  textAnchor?: "start" | "middle" | "end" | "inherit";
  payload?: { value?: unknown };
  width: number;
}) {
  const label = String(payload?.value ?? "");
  const lines = wrapLabel(label, width, 2);
  return (
    <text
      x={x}
      y={y}
      textAnchor={textAnchor}
      dominantBaseline="middle"
      fill="var(--betty-text-muted)"
      fontSize={12}
      fontWeight={500}
    >
      <title>{label}</title>
      {lines.map((line, index) => (
        <tspan key={index} x={x} dy={index ? 14 : (-(lines.length - 1) * 14) / 2}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

/** One level per dimension on a 0 to 5 scale: the outer ring is the top level. */
export function MaturityRadar({
  title,
  points,
}: {
  title: string;
  points: readonly { label: string; level: number }[];
}) {
  const [width, setWidth] = useState(0);
  const narrow = width > 0 && width < 420;
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium text-[var(--betty-text-muted)]">{title}</h3>
      <div aria-hidden="true" className="h-76">
        <ResponsiveContainer width="100%" height="100%" onResize={(next) => setWidth(next)}>
          <RadarChart data={[...points]} outerRadius={narrow ? "52%" : "72%"}>
            <PolarGrid stroke="var(--betty-border-strong)" />
            <PolarAngleAxis
              dataKey="label"
              tick={(props) => <SpokeLabel {...props} width={narrow ? 12 : 22} />}
              tickLine={false}
            />
            <PolarRadiusAxis angle={90} domain={[0, 5]} tick={false} axisLine={false} />
            <Radar
              dataKey="level"
              stroke="var(--betty-accent-600)"
              strokeWidth={1.5}
              fill="var(--betty-accent-500)"
              fillOpacity={0.28}
              isAnimationActive={false}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only">
        {points.map((point) => (
          <li key={point.label}>{`${point.label}: ${point.level}`}</li>
        ))}
      </ul>
    </div>
  );
}
