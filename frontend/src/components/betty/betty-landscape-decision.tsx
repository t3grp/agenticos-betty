"use client";

import { useTranslations } from "next-intl";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { buildSkillsGapQuadrant } from "@/lib/betty/readiness";
import type { BettyScope } from "@/lib/betty/scope";

import { unitFormat } from "./betty-exec-charts";
import { Panel, WIDE } from "./betty-exec-parts";

const percent = unitFormat("percent");
const HUES = ["var(--betty-chart-1)", "var(--betty-chart-3)", "var(--betty-accent-200)"];
const TICK = { fontSize: 12, fill: "var(--betty-text-muted)" };
const MUTED = "text-xs font-medium text-[var(--betty-text-muted)]";

/** Internal supply against market demand by capability, from the readiness rows the Skills screens read. */
export function LandscapeDecisionField({ scope }: { scope: BettyScope }) {
  const t = useTranslations("betty.landscape.decision");
  const query = useBettyReadiness(scope);
  const { ranked, unplotted, withheld } = buildSkillsGapQuadrant(
    (query.data?.slices.dashboard_skills_readiness_rollup ?? []).filter(
      (row) => row.values.readiness_scope !== "out_of_scope",
    ),
  );
  if (!ranked.length) return null;
  const decisions = [...new Set(ranked.map((point) => point.decision))];
  const columns = [t("demand"), t("supply"), t("decision")];
  const cells = (point: (typeof ranked)[number]) => [
    percent(point.demandIndex),
    percent(point.supplyIndex),
    t(`groups.${point.decision}`),
  ];
  return (
    <Panel title={t("title")} className={WIDE}>
      <div className="grid min-w-0 gap-4 md:grid-cols-2 md:items-start">
        <div className="grid min-w-0 gap-4" role="img" aria-label={t("title")}>
          <p className="text-sm font-medium text-[var(--betty-text-muted)]">{t("capabilities")}</p>
          <p className={MUTED}>{t("supplyAxis")}</p>
          <div className="h-[196px]">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 16, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid />
                <XAxis
                  type="number"
                  dataKey="demandIndex"
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  padding={{ left: 12, right: 12 }}
                  tick={TICK}
                  tickMargin={12}
                  tickFormatter={percent}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="supplyIndex"
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  padding={{ top: 12, bottom: 12 }}
                  width={48}
                  tick={TICK}
                  tickLine={false}
                  axisLine={false}
                />
                <ZAxis
                  type="number"
                  dataKey="supply"
                  domain={[0, Math.max(...ranked.map((point) => point.supply))]}
                  range={[90, 620]}
                />
                <Tooltip
                  cursor={false}
                  content={({ payload }) => (
                    <span className="rounded-lg border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-3 py-2 text-xs">
                      {payload[0]?.payload.capability}
                    </span>
                  )}
                />
                {decisions.map((decision, index) => (
                  <Scatter
                    key={decision}
                    data={ranked.filter((point) => point.decision === decision)}
                    fill={HUES[index % HUES.length]}
                    fillOpacity={0.85}
                    // i18n-exempt: CSS color interpolation, not visible copy.
                    stroke={`color-mix(in srgb, ${HUES[index % HUES.length]} 85%, var(--betty-text))`}
                    strokeWidth={1.5}
                    isAnimationActive={false}
                  />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div className={`flex flex-wrap justify-between gap-x-3 gap-y-1 ${MUTED}`}>
            <span>{t("size")}</span>
            <span className="ml-auto">{t("demandAxis")}</span>
          </div>
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-[var(--betty-text-muted)]">
            {decisions.map((decision, index) => (
              <li key={decision} className="flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-[3px]"
                  style={{ background: HUES[index % HUES.length] }}
                />
                {t(`groups.${decision}`)}
              </li>
            ))}
          </ul>
        </div>
        <table className="betty-table hidden md:table">
          <caption className="sr-only">{t("title")}</caption>
          <thead>
            <tr className="text-left">
              {[t("capability"), ...columns].map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranked.map((point) => (
              <tr key={point.capability}>
                <th scope="row" className="text-left">
                  {point.capability}
                </th>
                {cells(point).map((cell, index) => (
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="grid gap-3 md:hidden" aria-label={t("title")}>
          {ranked.map((point) => (
            <li
              key={point.capability}
              className="grid gap-2 border-b border-[var(--betty-border)] pb-3 last:border-b-0 last:pb-0"
            >
              <span className="text-[13px] font-semibold">{point.capability}</span>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                {cells(point).map((cell, index) => (
                  <div key={index}>
                    <dt className="text-xs text-[var(--betty-text-muted)]">{columns[index]}</dt>
                    <dd className="text-[13px] tabular-nums">{cell}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
      {unplotted + withheld > 0 && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">
          {t("left", { count: unplotted + withheld })}
        </p>
      )}
    </Panel>
  );
}
