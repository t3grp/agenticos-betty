"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ResponsiveContainer, Sankey } from "recharts";

import type { MappedRoleFamilies, PyramidOverlay } from "@/lib/betty/landscape-supplements";
import type { LandscapeData, LandscapeLink, LandscapePoint } from "@/lib/betty/landscape";

const CARD =
  "min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 md:col-span-2";
const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
type MatrixCell = { level: string; industry: string; count: number | null };

export function LandscapeMatrix({ cells }: { cells: MatrixCell[] }) {
  const t = useTranslations("betty.landscape");
  const [view, setView] = useState("count");
  const [selected, setSelected] = useState<MatrixCell | null>(null);
  const levels = [...new Set(cells.map((cell) => cell.level))];
  const industries = [...new Set(cells.map((cell) => cell.industry))];
  const visibleCount = (cell: MatrixCell | undefined) =>
    cell?.count != null && cell.count >= 5 ? cell.count : null;
  const maximum = Math.max(1, ...cells.map((cell) => visibleCount(cell) ?? 0));
  const columnTotal = (industry: string) => {
    const column = levels.map((level) =>
      cells.find((cell) => cell.level === level && cell.industry === industry),
    );
    return column.every((cell) => visibleCount(cell) !== null)
      ? column.reduce((total, cell) => total + visibleCount(cell)!, 0)
      : null;
  };
  return (
    <article className={CARD}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{t("panels.matrix")}</h2>
        {cells.length > 0 && (
          <div className="flex gap-2" aria-label={t("matrixValue")}>
            {["count", "share"].map((unit) => (
              <button
                key={unit}
                type="button"
                aria-pressed={view === unit}
                onClick={() => setView(unit)}
                className="rounded-lg border border-[var(--betty-border)] px-3 py-2 text-sm aria-pressed:bg-[var(--betty-series-1)] aria-pressed:text-white"
              >
                {t(unit === "count" ? "count" : "matrixShare")}
              </button>
            ))}
          </div>
        )}
      </div>
      {cells.length ? (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-sm">
            <caption className="sr-only">{t("panels.matrix")}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {t("category")}
                </th>
                {industries.map((industry) => (
                  <th key={industry} scope="col" className="min-w-28 px-2 py-3">
                    {industry}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {levels.map((level) => (
                <tr key={level}>
                  <th scope="row" className="pr-3 text-left font-normal">
                    {level}
                  </th>
                  {industries.map((industry) => {
                    const cell = cells.find(
                      (cell) => cell.level === level && cell.industry === industry,
                    );
                    const count = visibleCount(cell);
                    const total = columnTotal(industry);
                    const numeric =
                      view === "count"
                        ? count
                        : count !== null && total !== null
                          ? (count / total) * 100
                          : null;
                    return (
                      <td key={industry} className="p-0 text-center">
                        <button
                          type="button"
                          disabled={count === null}
                          aria-pressed={selected?.level === level && selected.industry === industry}
                          aria-label={`${level} · ${industry}`}
                          onClick={() => setSelected(cell!)}
                          className="w-full rounded p-3 tabular-nums outline-offset-2 disabled:cursor-default aria-pressed:outline-2"
                          style={
                            numeric === null
                              ? undefined
                              : {
                                  // i18n-exempt: CSS color interpolation, not visible copy.
                                  background: `color-mix(in srgb, var(--betty-series-1) ${Math.round(12 + (view === "count" ? numeric / maximum : numeric / 100) * 65)}%, transparent)`,
                                }
                          }
                        >
                          {numeric === null
                            ? t(view === "count" ? "suppressed" : "hidden")
                            : view === "count"
                              ? counts.format(numeric)
                              : `${numeric.toFixed(1)}%`}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("matrixUnavailable")}</p>
      )}
      {selected && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-sm">
            {t("matrixSelection", {
              level: selected.level,
              industry: selected.industry,
              count: counts.format(selected.count!),
            })}
          </p>
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="rounded-lg border border-[var(--betty-border)] px-3 py-2 text-sm"
          >
            {t("clearSelection")}
          </button>
        </div>
      )}
    </article>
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
  const sources = [...new Set(merged.map((link) => link.source))];
  const targets = [...new Set(merged.map((link) => link.target))];
  return {
    nodes: [...sources, ...targets].map((name) => ({ name })),
    links: merged.map((link) => ({
      source: sources.indexOf(link.source),
      target: sources.length + targets.indexOf(link.target),
      value: link.value,
    })),
  };
}

export function LandscapeStructure({ structure }: { structure: LandscapeData["structure"] }) {
  const t = useTranslations("betty.landscape");
  const links = [...structure.groupToFamily, ...structure.familyToProfile];
  const chart = landscapeSankeyData(structure.groupToFamily, t("otherGroups"), t("otherFamilies"));
  return (
    <article className={CARD}>
      <h2 className="mb-4 font-semibold">{t("structure")}</h2>
      {chart.links.length > 0 && (
        <div className="hidden h-[440px] md:block" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <Sankey
              data={chart}
              nodePadding={20}
              nodeWidth={12}
              margin={{ top: 15, right: 220, bottom: 15, left: 220 }}
              link={{ stroke: "var(--betty-series-1)", strokeOpacity: 0.25 }}
              node={({ x, y, width, height, payload }) => (
                <g>
                  <rect x={x} y={y} width={width} height={height} fill="var(--betty-series-1)" />
                  <text
                    x={x > 220 ? x + width + 8 : x - 8}
                    y={y + height / 2}
                    textAnchor={x > 220 ? "start" : "end"}
                    dominantBaseline="middle"
                    fill="var(--betty-text)"
                    fontSize={12}
                  >
                    {payload.name}
                  </text>
                </g>
              )}
            />
          </ResponsiveContainer>
        </div>
      )}
      {links.length ? (
        <details open className="overflow-x-auto">
          <summary className="mb-3 cursor-pointer text-sm">{t("structureTable")}</summary>
          <table className="w-full text-sm">
            <caption className="sr-only">{t("structure")}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left">
                  {t("source")}
                </th>
                <th scope="col" className="pb-3 text-left">
                  {t("target")}
                </th>
                <th scope="col" className="pb-3 text-right">
                  {t("count")}
                </th>
              </tr>
            </thead>
            <tbody>
              {links.map((link, index) => (
                <tr
                  key={`${link.source}-${link.target}-${index}`}
                  className="border-t border-[var(--betty-border)]"
                >
                  <th scope="row" className="py-3 pr-4 text-left font-normal">
                    {link.source}
                  </th>
                  <td className="py-3 pr-4">{link.target}</td>
                  <td className="py-3 text-right tabular-nums">
                    {link.count === null || link.count < 5
                      ? t("suppressed")
                      : counts.format(link.count)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("structureUnavailable")}</p>
      )}
      {structure.partial && (
        <p className="mt-3 text-sm text-[var(--betty-text-muted)]">{t("partialStructure")}</p>
      )}
    </article>
  );
}

/**
 * Pyramid overlay (source: LandscapePyramidOverlay). Internal headcount
 * (supply) against external market demand, by role family. Market postings
 * exist only for some countries: zero demand everywhere means no market
 * data, not zero market demand — demand is then not shown. The mapped
 * families count and its week-on-week change come from the comparison rows
 * and the role-family mapping snapshots; the change stays hidden until a
 * snapshot at least 7 days old exists.
 */
export function LandscapePyramidOverlay({
  overlay,
  mapped,
  snapshotsError = false,
}: {
  overlay: PyramidOverlay;
  mapped: MappedRoleFamilies;
  /** A failed snapshots read renders the load error, not the pending copy. */
  snapshotsError?: boolean;
}) {
  const t = useTranslations("betty.landscape");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  if (!overlay.rows.length) return null;
  const maximum = Math.max(1, ...overlay.rows.flatMap((row) => [row.supply ?? 0, row.demand ?? 0]));
  return (
    <article className={CARD}>
      <h2 className="mb-2 font-semibold">{t("comparison.title")}</h2>
      <p className="mb-4 text-sm text-[var(--betty-text-muted)]">
        {overlay.hasDemand ? t("comparison.note") : t("pyramid.noDemand")}
      </p>
      <div className="grid min-w-0 gap-4 lg:grid-cols-4">
        <div className="min-w-0 lg:col-span-3">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("comparison.title")}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left">
                  {t("category")}
                </th>
                <th scope="col" className="pb-3 text-right">
                  {t("comparison.supply")}
                </th>
                {overlay.hasDemand && (
                  <th scope="col" className="pb-3 text-right">
                    {t("comparison.demand")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {overlay.rows.map((row) => (
                <tr key={row.role} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="w-2/5 py-3 pr-4 text-left font-normal">
                    <span>{row.role}</span>
                    <span
                      aria-hidden="true"
                      className="mt-2 block h-1 overflow-hidden rounded bg-[var(--betty-border)]"
                    >
                      <span
                        className="block h-full rounded bg-[var(--betty-series-1)]"
                        style={{
                          width: `${Math.max(0, Math.min(100, ((row.supply ?? 0) / maximum) * 100))}%`,
                        }}
                      />
                    </span>
                    {overlay.hasDemand && (
                      <span
                        aria-hidden="true"
                        className="mt-1 block h-1 overflow-hidden rounded bg-[var(--betty-border)]"
                      >
                        <span
                          className="block h-full rounded bg-[var(--betty-accent-600)]"
                          style={{
                            width: `${Math.max(0, Math.min(100, ((row.demand ?? 0) / maximum) * 100))}%`,
                          }}
                        />
                      </span>
                    )}
                  </th>
                  <td className="py-3 text-right tabular-nums">
                    {row.supply === null ? t("suppressed") : counts.format(row.supply)}
                  </td>
                  {overlay.hasDemand && (
                    <td className="py-3 text-right tabular-nums">
                      {row.demand === null ? t("suppressed") : counts.format(row.demand)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {mapped.count !== null && (
          <div className="grid content-start gap-2 lg:border-l lg:border-[var(--betty-border)] lg:pl-4">
            <span className="text-sm text-[var(--betty-text-muted)]">
              {t("pyramid.mappedFamilies")}
            </span>
            <strong className="text-2xl font-semibold tabular-nums">
              {counts.format(mapped.count)}
            </strong>
            <span className="text-sm text-[var(--betty-text-muted)]">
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
    </article>
  );
}

/**
 * Diamond overlay: the "Client and diamond coverage" workbook chart as a
 * wide card. Categories that name missing data are stated, not ranked. A
 * share that is not available shows as unavailable, never as its headcount.
 */
export function LandscapeDiamondOverlay({
  rows,
  unknownTotal,
}: {
  rows: LandscapePoint[];
  /** Null when a contributing share is not available: the total is withheld. */
  unknownTotal: number | null;
}) {
  const t = useTranslations("betty.landscape");
  if (!rows.length && unknownTotal === 0) return null;
  return (
    <article className={CARD}>
      <h2 className="mb-4 font-semibold">{t("panels.diamond")}</h2>
      <table className="w-full text-sm">
        <caption className="sr-only">{t("panels.diamond")}</caption>
        <thead>
          <tr>
            <th scope="col" className="pb-3 text-left">
              {t("category")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("percent")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("count")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-[var(--betty-border)]">
              <th scope="row" className="w-3/4 py-3 pr-4 text-left font-normal">
                <span>{row.label}</span>
                {row.percent !== null && (
                  <span
                    aria-hidden="true"
                    className="mt-2 block h-1 overflow-hidden rounded bg-[var(--betty-border)]"
                  >
                    <span
                      className="block h-full rounded bg-[var(--betty-series-1)]"
                      style={{ width: `${Math.max(0, Math.min(100, row.percent))}%` }}
                    />
                  </span>
                )}
              </th>
              <td className="py-3 text-right align-top tabular-nums">
                {row.percent !== null ? `${row.percent.toFixed(1)}%` : t("unavailable")}
              </td>
              <td className="py-3 text-right align-top tabular-nums">
                {row.count !== null ? counts.format(row.count) : t("suppressed")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {unknownTotal === null ? (
        <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
          {t("diamond.unknownUnavailable")}
        </p>
      ) : unknownTotal > 0 ? (
        <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
          {t("diamond.unknown", { total: `${unknownTotal.toFixed(1)}%` })}
        </p>
      ) : null}
    </article>
  );
}
