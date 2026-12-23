"use client";

import { useTranslations } from "next-intl";
import { ResponsiveContainer, Sankey } from "recharts";
import type { ReadinessData } from "@/lib/betty/readiness";
import { readinessFlow, type FlowDomain } from "@/lib/betty/readiness-view";
import { BettyBarList, BettyFigureTable } from "./betty-charts";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const HUES = [800, 400, 600, 300, 700, 500].map((shade) => `var(--betty-accent-${shade})`);
const hue = (index: number) => HUES[index % HUES.length];

/** The gap between nodes and the height they need: a Sankey draws nothing when they do not fit. */
function sankeySize(nodes: number) {
  const nodePadding = nodes > 12 ? 8 : nodes > 6 ? 16 : 28;
  const needed = nodes * (nodePadding + 10) + 32;
  return { nodePadding, height: [240, 320, 384, 480, 640].find((size) => needed <= size) ?? 800 };
}

type NodeProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  payload?: { name?: string; value?: number };
  total?: number;
};
function FlowNode({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  payload,
  total = 1,
}: NodeProps) {
  const value = payload?.value ?? 0;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={3} fill={hue(index)} />
      <text
        x={x + width + 8}
        y={y + Math.max(height / 2, 10)}
        fontSize={11}
        fontWeight={600}
        dominantBaseline="middle"
        fill="var(--betty-text)"
      >
        {payload?.name}
        <tspan fontWeight={400} fill="var(--betty-text-muted)">
          {` ${counts.format(value)} · ${((value / total) * 100).toFixed(1)}%`}
        </tspan>
      </text>
    </g>
  );
}

type LinkProps = {
  sourceX?: number;
  sourceY?: number;
  sourceControlX?: number;
  targetX?: number;
  targetY?: number;
  targetControlX?: number;
  linkWidth?: number;
  index?: number;
};
function FlowLink({
  sourceX = 0,
  sourceY = 0,
  sourceControlX = 0,
  targetX = 0,
  targetY = 0,
  targetControlX = 0,
  linkWidth = 0,
  index = 0,
}: LinkProps) {
  const half = linkWidth / 2;
  return (
    <path
      d={`M${sourceX},${sourceY - half} C${sourceControlX},${sourceY - half} ${targetControlX},${targetY - half} ${targetX},${targetY - half} L${targetX},${targetY + half} C${targetControlX},${targetY + half} ${sourceControlX},${sourceY + half} ${sourceX},${sourceY + half} Z`}
      fill={hue(index)}
      fillOpacity={0.35}
    />
  );
}

/** Domain to action, weighted by people. A phone gets the largest flows as a ranked list. */
export function ReadinessFlow({ data }: { data: ReadinessData }) {
  const t = useTranslations("betty.readiness");
  const { nodes, links, withheld } = readinessFlow(data, (stage, value) =>
    stage === "domain"
      ? t(`flow.domains.${value as FlowDomain}`)
      : stage === "capability"
        ? value
        : t(`flow.${stage}`, { value: value || t("unavailable") }),
  );
  const targets = new Set(links.map((link) => link.target));
  const total = links
    .filter((link) => !targets.has(link.source))
    .reduce((sum, link) => sum + link.value, 0);
  const sources = new Set(links.map((link) => link.source));
  const { nodePadding, height } = sankeySize(Math.max(sources.size, targets.size));
  const name = (index: number) => nodes[index]!.name;
  const ranked = [...links]
    .sort((a, b) => b.value - a.value)
    .map((link) => ({
      key: `${link.source}:${link.target}`,
      label: `${name(link.source)} → ${name(link.target)}`,
      value: link.value,
    }));
  return (
    <div className="grid min-w-0 gap-2">
      <div className="hidden min-w-0 md:block">
        <figure role="img" aria-label={t("panels.flow")} className="m-0 min-w-0" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <Sankey
              data={{ nodes, links }}
              nodePadding={nodePadding}
              nodeWidth={12}
              margin={{ top: 8, right: 190, bottom: 20, left: 8 }}
              node={<FlowNode total={total} />}
              link={<FlowLink />}
            />
          </ResponsiveContainer>
        </figure>
        <BettyFigureTable
          label={t("panels.flow")}
          columns={[t("flow.step"), t("flow.metric")]}
          rows={ranked.map(({ label, value }) => [label, counts.format(value)])}
        />
      </div>
      <div className="min-w-0 md:hidden">
        <p className="mb-3 text-right text-xs text-[var(--betty-text-muted)]">{t("flow.metric")}</p>
        <BettyBarList
          label={t("panels.flow")}
          limit={10}
          format={(value) => counts.format(value)}
          items={ranked}
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="betty-chip">{t("flow.heuristic")}</span>
        <span className="min-w-0 text-xs text-[var(--betty-text-muted)]">
          {t("flow.note")} {withheld ? t("flow.withheld", { count: withheld }) : null}
        </span>
      </div>
    </div>
  );
}
