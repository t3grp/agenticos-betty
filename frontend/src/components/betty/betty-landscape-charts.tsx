"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ResponsiveContainer, Sankey } from "recharts";

import { buildPyramidOverlay, type MappedRoleFamilies } from "@/lib/betty/landscape-supplements";
import type { LandscapeData, LandscapeLink } from "@/lib/betty/landscape";

import { AxisBars, RankedBars, unitFormat } from "./betty-exec-charts";
import { Panel, PanelMetrics, Segmented, WIDE } from "./betty-exec-parts";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const percent = unitFormat("percent");
type MatrixCell = { level: string; industry: string; count: number | null };
const VIEWS = ["count", "share"] as const;
/** Betty-next's five heat steps on the accent ramp; the darkest two carry white figures. */
const HEAT = [200, 400, 500, 600, 700];

export function LandscapeMatrix({ cells }: { cells: MatrixCell[] }) {
  const t = useTranslations("betty.landscape");
  const [view, setView] = useState<(typeof VIEWS)[number]>("count");
  const [selected, setSelected] = useState<MatrixCell | null>(null);
  if (!cells.length) return null;
  const levels = [...new Set(cells.map((cell) => cell.level))];
  const industries = [...new Set(cells.map((cell) => cell.industry))];
  const cellAt = (level: string, industry: string) =>
    cells.find((cell) => cell.level === level && cell.industry === industry);
  const visibleCount = (cell: MatrixCell | undefined) =>
    cell?.count != null && cell.count >= 5 ? cell.count : null;
  // A total beside hidden cells would give them away, so every part must be visible.
  const total = (parts: (MatrixCell | undefined)[]) =>
    parts.every((cell) => visibleCount(cell) !== null)
      ? parts.reduce((sum, cell) => sum + visibleCount(cell)!, 0)
      : null;
  const figure = (level: string, industry: string) => {
    const count = visibleCount(cellAt(level, industry));
    if (view === "count" || count === null) return count;
    const column = total(levels.map((row) => cellAt(row, industry)));
    return column === null ? null : Math.round((count / column) * 100);
  };
  const maximum = Math.max(
    1,
    ...levels.flatMap((level) => industries.map((industry) => figure(level, industry) ?? 0)),
  );
  const grandTotal = total(
    levels.flatMap((level) => industries.map((industry) => cellAt(level, industry))),
  );
  return (
    <>
      <Panel
        title={t("panels.matrix")}
        description={t("matrixNote")}
        className={WIDE}
        action={
          <Segmented
            label={t("matrixValue")}
            options={VIEWS.map((id) => ({
              id,
              label: t(id === "count" ? "matrixCount" : "matrixShare"),
            }))}
            value={view}
            onChange={setView}
          />
        }
      >
        <div className="grid min-w-0 gap-3">
          <div className="overflow-x-auto">
            <table
              className={`w-full border-separate border-spacing-1 text-[11px] leading-[14px] ${industries.length > 3 ? "min-w-[420px]" : ""}`}
            >
              <caption className="sr-only">{t("panels.matrix")}</caption>
              <thead>
                <tr className="text-[var(--betty-text-muted)]">
                  <th scope="col" className="sr-only">
                    {t("matrixLevel")}
                  </th>
                  {industries.map((industry) => (
                    <th key={industry} scope="col" className="px-1 text-center font-medium">
                      {industry}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {levels.map((level) => (
                  <tr key={level}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-[var(--betty-surface)] px-1 text-left font-medium text-[var(--betty-text-muted)]"
                    >
                      <span className="block max-w-28 truncate sm:max-w-48" title={level}>
                        {level}
                      </span>
                    </th>
                    {industries.map((industry) => {
                      const cell = cellAt(level, industry);
                      const count = visibleCount(cell);
                      const value = figure(level, industry);
                      const tier =
                        value === null ? 0 : Math.max(1, Math.ceil((value / maximum) * 5));
                      return (
                        <td key={industry} className="min-w-8 p-0 text-center">
                          <button
                            type="button"
                            disabled={count === null}
                            aria-pressed={
                              selected?.level === level && selected.industry === industry
                            }
                            aria-label={`${level} \u00b7 ${industry}`}
                            onClick={() => setSelected(cell!)}
                            className={`w-full rounded-[4px] px-1 py-1 tabular-nums disabled:cursor-default aria-pressed:outline-2 aria-pressed:outline-[var(--betty-focus)] ${value === null ? "border border-dashed border-[var(--betty-border-strong)] text-[var(--betty-text-faint)]" : ""} ${tier > 2 ? "text-white" : ""} ${tier > 0 && tier <= 2 ? "text-[#0a0a0a]" : ""}`}
                            style={
                              value === null
                                ? undefined
                                : { background: `var(--betty-accent-${HEAT[tier - 1]})` }
                            }
                          >
                            {value === null
                              ? t(count === null ? "suppressed" : "hidden")
                              : counts.format(value)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div
            aria-hidden="true"
            className="flex flex-wrap items-center gap-1.5 text-[11px] leading-[14px] text-[var(--betty-text-muted)]"
          >
            {t("matrixLess")}
            <span className="size-3 rounded-[4px] bg-[var(--betty-chart-track)]" />
            {HEAT.map((step) => (
              <span
                key={step}
                className="size-3 rounded-[4px]"
                style={{ background: `var(--betty-accent-${step})` }}
              />
            ))}
            {t("matrixMore")}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] leading-[14px] text-[var(--betty-text-faint)]">
            <span>
              {grandTotal === null
                ? t("matrixTotalHidden")
                : t("matrixTotal", { total: counts.format(grandTotal) })}
            </span>
            {selected && (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--betty-text)] hover:bg-[var(--betty-page)] pointer-coarse:min-h-11"
              >
                {t("clearSelection")}
              </button>
            )}
          </div>
        </div>
      </Panel>
      {selected && (
        <div role="status" className={WIDE}>
          <Panel
            title={t("matrixSelection", { level: selected.level, industry: selected.industry })}
            description={t("matrixSelectionNote")}
          >
            <PanelMetrics
              items={[
                { key: "level", label: t("matrixLevel"), value: selected.level },
                { key: "industry", label: t("matrixIndustry"), value: selected.industry },
                {
                  key: "records",
                  label: t("matrixRecords"),
                  value: counts.format(selected.count!),
                },
              ]}
            />
          </Panel>
        </div>
      )}
    </>
  );
}

/** Node identity includes its column, so equal group/family labels cannot form loops. */
export function landscapeSankeyData(
  links: LandscapeLink[],
  otherGroups: string,
  otherFamilies: string,
) {
  const visible = links.filter((link) => link.count !== null && link.count >= 5);
  const largest = (key: "source" | "target", limit: number) => {
    const totals = new Map<string, number>();
    for (const link of visible) {
      if (!/^other\b/i.test(link[key]))
        totals.set(link[key], (totals.get(link[key]) ?? 0) + link.count!);
    }
    return new Set(
      [...totals]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([name]) => name),
    );
  };
  const groups = largest("source", 8);
  const families = largest("target", 10);
  const merged: { source: string; target: string; value: number }[] = [];
  for (const link of visible) {
    const source = groups.has(link.source) ? link.source : otherGroups;
    const target = families.has(link.target) ? link.target : otherFamilies;
    const existing = merged.find((link) => link.source === source && link.target === target);
    if (existing) existing.value += link.count!;
    else merged.push({ source, target, value: link.count! });
  }
  // Nodes take their place, and so their colour, in the order the links name them.
  const nodes: string[] = [];
  const index = (column: string, name: string) => {
    const key = `${column}:${name}`;
    if (!nodes.includes(key)) nodes.push(key);
    return nodes.indexOf(key);
  };
  const flows = merged.map((link) => ({
    source: index("group", link.source),
    target: index("family", link.target),
    value: link.value,
  }));
  return { nodes: nodes.map((key) => ({ name: key.slice(key.indexOf(":") + 1) })), links: flows };
}

/** Betty-next's Sankey ramp: light and dark steps alternate so neighbours stay apart. */
const FLOW = [800, 400, 600, 300, 700, 500];
const flowColor = (index: number) => `var(--betty-accent-${FLOW[index % FLOW.length]})`;
const HEIGHTS = [240, 320, 384, 480, 640, 800];
/** More nodes and links than this and the link figures would collide; the nodes keep theirs. */
const LABELLED_LINKS = 24;

type FlowNodeProps = {
  x: number;
  y: number;
  width: number;
  height: number;
  index: number;
  payload: { name: string; value?: number };
};

function FlowNode({
  x,
  y,
  width,
  height,
  index,
  payload,
  total,
}: FlowNodeProps & { total: number }) {
  const value = payload.value ?? 0;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={3} fill={flowColor(index)} />
      <text
        x={x + width + 8}
        y={y + Math.max(height / 2, 10)}
        dominantBaseline="middle"
        fill="var(--betty-text)"
        fontSize={11}
        fontWeight={600}
      >
        {payload.name}
        <tspan fill="var(--betty-text-muted)" fontWeight={400}>
          {` ${counts.format(value)} \u00b7 ${percent((value / total) * 100)}`}
        </tspan>
      </text>
    </g>
  );
}

type FlowLinkProps = {
  sourceX: number;
  sourceY: number;
  sourceControlX: number;
  targetX: number;
  targetY: number;
  targetControlX: number;
  linkWidth: number;
  index: number;
  payload: { value: number };
};

function FlowLink({ labelled, ...link }: FlowLinkProps & { labelled: boolean }) {
  const { sourceX: x0, sourceY: y0, targetX: x1, targetY: y1 } = link;
  const half = link.linkWidth / 2;
  const [c0, c1] = [link.sourceControlX, link.targetControlX];
  return (
    <g>
      <path
        // i18n-exempt: SVG path data, not visible copy.
        d={`M${x0},${y0 - half} C${c0},${y0 - half} ${c1},${y1 - half} ${x1},${y1 - half} L${x1},${y1 + half} C${c1},${y1 + half} ${c0},${y0 + half} ${x0},${y0 + half} Z`}
        fill={flowColor(link.index)}
        fillOpacity={0.35}
      />
      {labelled && link.linkWidth >= 16 && (
        <text
          x={(x0 + x1) / 2}
          y={(y0 + y1) / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--betty-text)"
          fontSize={11}
        >
          {counts.format(link.payload.value)}
        </text>
      )}
    </g>
  );
}

export function LandscapeStructure({ structure }: { structure: LandscapeData["structure"] }) {
  const t = useTranslations("betty.landscape");
  const others = [t("otherGroups"), t("otherFamilies")];
  const chart = landscapeSankeyData(structure.groupToFamily, others[0]!, others[1]!);
  const title = t("structure");
  if (!chart.links.length)
    return structure.groupToFamily.length ? (
      <Panel title={title} className={WIDE}>
        <p className="text-xs text-[var(--betty-text-muted)]">{t("structureHidden")}</p>
      </Panel>
    ) : null;
  const sources = new Set(chart.links.map((link) => link.source));
  const inflow = (index: number) =>
    chart.links.filter((link) => link.target === index).reduce((sum, link) => sum + link.value, 0);
  const total = chart.links.reduce((sum, link) => sum + link.value, 0);
  const targets = chart.nodes.flatMap((node, index) =>
    sources.has(index) ? [] : [{ node, index }],
  );
  const named = (names: string[]) => names.filter((name) => !others.includes(name)).length;
  const busiest = Math.max(sources.size, targets.length);
  const nodePadding = busiest > 12 ? 8 : busiest > 6 ? 16 : 28;
  const need = busiest * (nodePadding + 10) + 32;
  const right = Math.min(
    320,
    Math.max(
      80,
      ...targets.map(({ node, index }) =>
        Math.round((node.name.length + counts.format(inflow(index)).length + 7) * 6.5 + 16),
      ),
    ),
  );
  const labelled = chart.nodes.length + chart.links.length <= LABELLED_LINKS;
  const rows = chart.links
    .map((link) => ({
      label: t("structureRow", {
        group: chart.nodes[link.source]!.name,
        family: chart.nodes[link.target]!.name,
      }),
      value: link.value,
    }))
    .sort((a, b) => b.value - a.value);
  const hidden = structure.groupToFamily.some((link) => link.count === null || link.count < 5);
  const note = {
    groups: named([...sources].map((index) => chart.nodes[index]!.name)),
    families: named(targets.map(({ node }) => node.name)),
  };
  return (
    <Panel
      title={title}
      description={
        // A total over part of the links is not the number of eligible employees.
        structure.total === null || structure.partial || hidden
          ? t("structureNoteHidden", note)
          : t("structureNote", { ...note, total: counts.format(structure.total) })
      }
      className={WIDE}
    >
      <div
        aria-hidden="true"
        className="hidden min-w-0 md:block"
        style={{ height: HEIGHTS.find((step) => step >= need) ?? 800 }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <Sankey
            data={chart}
            nodePadding={nodePadding}
            nodeWidth={12}
            margin={{ top: 8, right, bottom: 20, left: 8 }}
            link={(props: FlowLinkProps) => <FlowLink {...props} labelled={labelled} />}
            node={(props: FlowNodeProps) => <FlowNode {...props} total={total} />}
          />
        </ResponsiveContainer>
      </div>
      <div className="md:hidden">
        <RankedBars
          title={title}
          rows={rows}
          unit="count"
          color="var(--betty-chart-1)"
          limit={10}
          metricLabel={t("structureFlow")}
        />
      </div>
      <ul className="sr-only">
        {rows.map((row) => (
          <li key={row.label}>{`${row.label}: ${counts.format(row.value)}`}</li>
        ))}
      </ul>
      {hidden && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{t("structureHidden")}</p>
      )}
      {structure.partial && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{t("partialStructure")}</p>
      )}
    </Panel>
  );
}

/**
 * Internal headcount (supply) against external market demand, by role family.
 * Market postings exist only for some countries: zero demand everywhere means no
 * market data, not zero market demand, so demand is then not shown. The mapped
 * families count and its week-on-week change come from the comparison rows and
 * the role-family mapping snapshots.
 */
export function LandscapePyramidOverlay({
  comparison,
  mapped,
  snapshotsError = false,
}: {
  comparison: LandscapeData["comparison"];
  mapped: MappedRoleFamilies;
  /** A failed snapshots read renders the load error, not the pending copy. */
  snapshotsError?: boolean;
}) {
  const t = useTranslations("betty.landscape");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  const overlay = buildPyramidOverlay(comparison);
  if (!overlay.rows.length) return null;
  return (
    <Panel
      title={t("comparison.title")}
      description={overlay.hasDemand ? t("comparison.note") : t("pyramid.noDemand")}
      className={WIDE}
    >
      <div className="grid min-w-0 gap-4 lg:grid-cols-4">
        <div className="min-w-0 lg:col-span-3">
          <AxisBars
            title={t("comparison.title")}
            categories={overlay.rows.map((row) => row.role)}
            series={[
              {
                name: t("comparison.supply"),
                values: overlay.rows.map((row) => row.supply),
                color: overlay.hasDemand ? undefined : "var(--betty-chart-ink)",
              },
              ...(overlay.hasDemand
                ? [
                    {
                      name: t("comparison.demand"),
                      values: overlay.rows.map((row) => row.demand),
                      color: "var(--betty-chart-3)",
                    },
                  ]
                : []),
            ]}
            unit="count"
            metricLabel={t("metric.headcount")}
          />
        </div>
        {mapped.count !== null && (
          <div className="grid content-start gap-2 lg:border-l lg:border-[var(--betty-border)] lg:pl-4">
            <span className="text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
              {t("pyramid.mappedFamilies")}
            </span>
            <strong className="text-2xl font-semibold tabular-nums">
              {counts.format(mapped.count)}
            </strong>
            <span className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
              {t("pyramid.mappedCaption")}
            </span>
            <span className="text-xs text-[var(--betty-text-muted)]">
              {snapshotsError ? (
                <span role="alert">{t("loadError")}</span>
              ) : mapped.change ? (
                t("pyramid.mappedChange", {
                  change: tSourceCopy("landscape.mappedChange", {
                    amount: mapped.change.amount,
                    date: mapped.change.date,
                  }),
                })
              ) : (
                t("pyramid.mappedChangePending")
              )}
            </span>
          </div>
        )}
      </div>
    </Panel>
  );
}
