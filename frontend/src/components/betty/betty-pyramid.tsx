"use client";
import { useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { formatCount } from "./betty-planning-charts";

type Level = { key: string; label: string; value: number | null };

/** Levels down the side with bars growing left from a centre axis, on a mirrored scale. */
export function BettyPyramid({ label, rows }: { label: string; rows: readonly Level[] }) {
  const t = useTranslations("betty.planning");
  const plotted = rows.flatMap((row) =>
    row.value === null ? [] : [{ label: row.label, value: -row.value }],
  );
  const withheld = rows.filter((row) => row.value === null).map((row) => row.label);
  const largest = Math.max(1, ...plotted.map((row) => -row.value));
  const magnitude = 10 ** Math.floor(Math.log10(largest));
  const edge = Math.ceil(largest / magnitude) * magnitude;
  const tick = { fontSize: 11, fontWeight: 600, fill: "var(--betty-pyramid-text)" };
  return (
    <>
      <figure
        role="img"
        aria-label={label}
        className="betty-pyramid m-0 min-w-0"
        style={{ height: plotted.length * 34 + 96 }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={plotted}
            layout="vertical"
            margin={{ top: 24, right: 20, bottom: 24, left: 0 }}
          >
            <CartesianGrid horizontal={false} />
            <XAxis
              type="number"
              domain={[-edge, edge]}
              ticks={Array.from({ length: 21 }, (_, index) => ((index - 10) * edge) / 10)}
              interval={0}
              tick={({ x, y, index, payload }) => (
                // A phone has room for every fifth label only.
                <text
                  x={x}
                  y={y}
                  dy={10}
                  textAnchor="middle"
                  className={`recharts-cartesian-axis-tick-value ${index % 5 ? "max-md:hidden" : ""}`}
                >
                  {formatCount(Math.abs(payload.value))}
                </text>
              )}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={124}
              tick={tick}
              tickLine={false}
              axisLine={false}
              interval={0}
            />
            <ReferenceLine x={0} stroke="var(--betty-pyramid-text)" />
            <Bar
              dataKey="value"
              fill="var(--betty-accent-400)"
              maxBarSize={26}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="value"
                position="center"
                formatter={(value) => formatCount(Math.abs(Number(value)))}
                style={{ fontSize: 11, fontWeight: 600, fill: "var(--betty-accent-950)" }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </figure>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td>{row.value === null ? t("hidden") : formatCount(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {withheld.length > 0 && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">
          {t("withheldList", { list: withheld.join(", ") })}
        </p>
      )}
    </>
  );
}
