"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ResponsiveContainer, Tooltip, Treemap } from "recharts";

import { CONTRACT_END_BANDS, type LandscapeData, type LandscapePoint } from "@/lib/betty/landscape";
import { isUnknownCategory, splitUnknownCategories } from "@/lib/betty/landscape-supplements";

import { AxisBars, RankedBars, unitFormat } from "./betty-exec-charts";
import { BettyHero, Panel, PanelMetrics, WIDE, type Kpi } from "./betty-exec-parts";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const percent = unitFormat("percent");
const ratioText = unitFormat("ratio", true);
const NOTE = "text-xs tracking-[0.15px] text-[var(--betty-text-muted)]";

export function LandscapeHero({
  data,
  tab,
  country,
  tabs,
}: {
  data: LandscapeData;
  tab: string;
  country: string;
  tabs: ReactNode;
}) {
  const t = useTranslations("betty.landscape");
  const career = data.panels.career ?? [];
  const complete =
    career.length > 0 && career.every((row) => row.count !== null && !row.withheld && !row.pooled);
  const total = complete ? career.reduce((sum, row) => sum + row.count!, 0) : 0;
  const managers = career.find((row) => /^manager$/i.test(row.label))?.count;
  const consultants = career.find((row) => /^consultant$/i.test(row.label))?.count;
  const depth = managers != null && consultants != null ? managers + consultants : null;
  const widest = [...career]
    .filter((row) => row.count !== null && !isUnknownCategory(row.label))
    .sort((a, b) => b.count! - a.count!)[0];
  const leadership =
    complete && career.some((row) => /md|director/i.test(row.label))
      ? career
          .filter((row) => /md|director/i.test(row.label))
          .reduce((sum, row) => sum + row.count!, 0)
      : null;
  const top = (key: string, by: "percent" | "count" = "percent") =>
    [...(data.panels[key] ?? [])]
      .filter((row) => row.count !== null && !row.withheld)
      .sort((a, b) => (b[by] ?? b.count!) - (a[by] ?? a.count!))[0];
  const visible = (row: LandscapePoint | undefined) =>
    row?.percent != null && !row.withheld
      ? { label: row.label, share: percent(row.percent) }
      : null;
  const read = (row: { label: string; share: string } | null, key: "hero.leadsAt" | "hero.at") =>
    row ? t(key, row) : t("unavailable");

  let title = t("hero.shapeUnavailable", { country });
  let copy = t("hero.shapeCopyUnavailable", { country });
  let stats: Kpi[] = [
    {
      label: t("hero.diamondDepth"),
      value: depth === null ? t("hidden") : counts.format(depth),
      detail:
        managers != null && consultants != null
          ? t("hero.depthDetail", {
              managers: counts.format(managers),
              consultants: counts.format(consultants),
            })
          : undefined,
    },
    {
      label: t("hero.leadershipShare"),
      value: leadership === null || !total ? t("hidden") : percent((leadership / total) * 100),
      detail: t("hero.leadershipDetail"),
    },
  ];
  if (tab === "shape" && complete && total > 0 && depth !== null) {
    title =
      depth > 0
        ? t("hero.shape", { country, share: Math.round((depth / total) * 100) })
        : t("hero.shapeNoMiddle", { country });
    if (widest)
      copy = t("hero.shapeCopy", {
        country,
        count: counts.format(total),
        level: widest.label,
        share: Math.round((widest.count! / total) * 100),
      });
  }
  if (tab === "organization") {
    const workforce = data.panels.workforce ?? [];
    const split = workforce.length > 1 && workforce.every((row) => row.percent !== null);
    const core = visible(workforce.find((row) => /employee|full.time/i.test(row.label)));
    const profile = top("jobProfile");
    title = t(split ? "hero.mixSplit" : "hero.mix", { country });
    copy = t("hero.mixCopy");
    stats = [
      {
        label: t("hero.coreCapacity"),
        value: read(core && { ...core, label: t("worker.employee") }, "hero.leadsAt"),
        detail: t("hero.coreDetail"),
      },
      {
        label: t("hero.partner"),
        value: read(visible(top("partner")), "hero.at"),
        detail: t("hero.partnerDetail"),
      },
      {
        label: t("hero.talentShape"),
        value: read(visible(top("employeeType")), "hero.at"),
        detail: profile ? t("hero.talentDetail", { profile: profile.label }) : undefined,
      },
    ];
  }
  if (tab === "risk") {
    const tenure = data.panels.tenure ?? [];
    const hasSpan = Boolean(data.panels.managerSpan?.length);
    const early = visible(tenure.find((row) => /<\s*2|under\s*2|0-2/i.test(row.label)));
    const shelf = visible(top("tenure"));
    const span = top("managerSpan", "count");
    title = t(
      tenure.length && hasSpan
        ? "hero.riskBoth"
        : tenure.length
          ? "hero.riskTenure"
          : hasSpan
            ? "hero.riskSpan"
            : "hero.riskUnavailable",
      { country },
    );
    copy = t("hero.riskCopy");
    stats = [
      {
        label: t("hero.earlyTenure"),
        value: early?.share ?? t("unavailable"),
        detail: t("hero.earlyDetail"),
      },
      {
        label: t("hero.tenureShelf"),
        value: shelf?.share ?? t("unavailable"),
        detail: shelf ? t("hero.shelfDetail", { band: shelf.label }) : undefined,
      },
      {
        label: t("hero.managerSpan"),
        value: span ? counts.format(span.count!) : t("unavailable"),
        detail: span ? t("hero.spanDetail", { band: span.label }) : undefined,
      },
    ];
  }
  return (
    <BettyHero id="betty-landscape-title" title={title} copy={copy} stats={stats} tabs={tabs} />
  );
}

type Tile = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  name?: string;
  value?: number;
  change?: unknown;
};

/** Growing, steady and declining follow the whole-number change, as the key above the tiles reads. */
function changeTone(change: number): "good" | "steady" | "risk" {
  const rounded = Math.round(change);
  return rounded >= 0 ? "good" : rounded <= -8 ? "risk" : "steady";
}

function signedPercent(change: number) {
  return (change > 0 ? "+" : "") + percent(change);
}

function DemandTile({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  depth,
  name = "",
  value = 0,
  change,
}: Tile) {
  const t = useTranslations("betty.landscape");
  if (depth !== 1 || width <= 0 || height <= 0) return <g />;
  const room = Math.floor((width - 16) / 6.6);
  const label = name.length <= room ? name : `${name.slice(0, room - 1).trimEnd()}…`;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        className="betty-tone-fill"
        data-tone={typeof change === "number" ? changeTone(change) : "none"}
        stroke="var(--betty-surface)"
        strokeWidth={2}
      />
      {height > 22 && room >= 4 && (
        <text x={x + 8} y={y + 20} fill="var(--betty-text)" fontSize={11} fontWeight={700}>
          {label}
        </text>
      )}
      {width > 86 && height > 42 && (
        <text x={x + 8} y={y + 38} fill="var(--betty-text-muted)" fontSize={11}>
          {typeof change === "number"
            ? signedPercent(change)
            : t("roleTile", { count: counts.format(value) })}
        </text>
      )}
    </g>
  );
}

export function LandscapeRoleDemand({ rows }: { rows: LandscapeData["roleDemand"] }) {
  const t = useTranslations("betty.landscape");
  const visible = rows.filter((row) => row.count !== null && !row.withheld);
  const trend = visible.some((row) => row.change !== null);
  const hidden = rows.length - visible.length;
  return (
    <Panel
      title={t("panels.roleDemand")}
      description={
        trend
          ? t("roleTrendNote")
          : t("roleSnapshotNote", {
              count: visible.length,
              start: rows[0]?.start ?? "",
              end: rows[0]?.end ?? "",
            })
      }
      className={WIDE}
    >
      {trend && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("roleKey.label")}>
          <span className="betty-chip" data-tone="good">
            {t("roleKey.growing")}
          </span>
          <span className="betty-chip" data-tone="soft">
            {t("roleKey.steady")}
          </span>
          <span className="betty-chip" data-tone="risk">
            {t("roleKey.declining")}
          </span>
        </div>
      )}
      {visible.length > 0 && (
        <>
          <div className="hidden h-120 md:block" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <Treemap
                data={visible.map((row) => ({
                  name: row.label,
                  value: row.count,
                  change: row.change,
                }))}
                dataKey="value"
                nameKey="name"
                isAnimationActive={false}
                content={<DemandTile />}
              >
                <Tooltip formatter={(value) => counts.format(Number(value))} />
              </Treemap>
            </ResponsiveContainer>
          </div>
          <div className="md:hidden">
            <RankedBars
              title={t("panels.roleDemand")}
              rows={visible.map((row) => ({ label: row.label, value: row.count }))}
              unit="count"
              metricLabel={t("postings")}
              limit={10}
            />
          </div>
          <ul className="sr-only">
            {visible.map((row, index) => (
              <li key={index}>
                {t("roleRow", {
                  role: row.label,
                  count: counts.format(row.count!),
                  change: row.change === null ? t("unavailable") : signedPercent(row.change),
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      {hidden > 0 && <p className={`mt-3 ${NOTE}`}>{t("roleHidden", { count: hidden })}</p>}
    </Panel>
  );
}

export function LandscapeContractorPanel({
  data,
  country,
}: {
  data: NonNullable<LandscapeData["contractor"]>;
  country: string;
}) {
  const t = useTranslations("betty.landscape");
  const share =
    data.total !== null &&
    data.ending90 !== null &&
    data.total >= data.ending90 &&
    data.total - data.ending90 >= 5
      ? (data.ending90 / data.total) * 100
      : null;
  const figure = (value: number | null) => (value === null ? t("hidden") : counts.format(value));
  const value = (row: LandscapePoint) => (row.withheld ? null : row.count);
  const text = (row: LandscapePoint) => t(row.withheld ? "hidden" : "suppressed");
  const { ranked, unknownTotal } = splitUnknownCategories(data.serviceGroups, value);
  return (
    <Panel
      title={t("contractor.title")}
      description={t("contractor.note", { country, date: data.asOf })}
      className={WIDE}
    >
      <div className="grid min-w-0 gap-4">
        <PanelMetrics
          items={[
            { key: "active", label: t("contractor.active"), value: figure(data.total) },
            {
              key: "ending90",
              label: t("contractor.ending90"),
              value: figure(data.ending90),
              detail: share === null ? undefined : t("contractor.share", { share: percent(share) }),
            },
          ]}
        />
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0">
            <RankedBars
              title={t("contractor.services")}
              showTitle
              rows={ranked.map((row) => ({ label: row.label, value: value(row), text: text(row) }))}
              unit="count"
              metricLabel={t("contractor.metric")}
            />
            {unknownTotal !== 0 && (
              <p className={`mt-3 ${NOTE}`}>
                {unknownTotal === null
                  ? t("unknown.withheld")
                  : t("contractor.unknown", { total: counts.format(unknownTotal) })}
              </p>
            )}
          </div>
          <AxisBars
            title={t("contractor.timing")}
            showTitle
            categories={data.endBands.map((row) =>
              CONTRACT_END_BANDS.some((band) => band === row.label)
                ? t(`contractor.bands.${row.label}`)
                : row.label,
            )}
            series={[{ name: t("contractor.metric"), values: data.endBands.map(value) }]}
            texts={data.endBands.map((row) => (value(row) === null ? text(row) : undefined))}
            unit="count"
            metricLabel={t("contractor.metric")}
          />
        </div>
      </div>
    </Panel>
  );
}

export function LandscapeContent({
  rows,
  country,
}: {
  rows: LandscapeData["content"];
  country: string;
}) {
  const t = useTranslations("betty.landscape");
  return (
    <Panel title={t("content.title")} className={WIDE}>
      <PanelMetrics
        items={rows.map((row) => ({
          key: row.metric,
          label:
            row.metric === "person_skills" || row.metric === "learning_enrolments"
              ? t(`content.${row.metric}`)
              : row.metric,
          value:
            row.count === null
              ? t(row.withheld ? "hidden" : "suppressed")
              : counts.format(row.count),
          detail:
            row.people === null
              ? t("content.noteHidden", { country })
              : t("content.note", { country, people: counts.format(row.people) }),
        }))}
      />
    </Panel>
  );
}

export function LandscapeLifecycle({
  rows,
  className,
}: {
  rows: LandscapePoint[];
  className?: string;
}) {
  const t = useTranslations("betty.landscape");
  return (
    <Panel title={t("panels.lifecycle")} className={className}>
      <PanelMetrics
        items={rows.map((row, index) => ({
          key: `${row.label}-${index}`,
          label: row.label,
          value:
            row.count === null || row.withheld
              ? t(row.withheld ? "hidden" : "suppressed")
              : counts.format(row.count),
        }))}
      />
    </Panel>
  );
}

export function LandscapeAtp({ rows }: { rows: LandscapeData["atp"] }) {
  const t = useTranslations("betty.landscape");
  const hiddenYears = (row: LandscapeData["atp"][number]) =>
    (["fy25", "fy26", "fy27"] as const)
      .filter((year) => row[year] === null)
      .map((year) => year.toUpperCase());
  return (
    <Panel title={t("atp.title")} description={t("atp.note")} className={WIDE}>
      <AxisBars
        title={t("atp.title")}
        categories={rows.map((row) => row.label)}
        series={[
          { name: "FY25", values: rows.map((row) => row.fy25), color: "var(--betty-chart-2)" },
          { name: "FY26", values: rows.map((row) => row.fy26), color: "var(--betty-chart-1)" },
          { name: "FY27", values: rows.map((row) => row.fy27), color: "var(--betty-chart-3)" },
        ]}
        texts={rows.map((row) => {
          const years = hiddenYears(row);
          return years.length ? t("atp.hiddenYears", { years: years.join(", ") }) : undefined;
        })}
        unit="count"
        columns
        metricLabel={t("atp.title")}
      />
    </Panel>
  );
}

export function LandscapeMdRatio({
  rows,
  className,
}: {
  rows: LandscapePoint[];
  className?: string;
}) {
  const t = useTranslations("betty.landscape");
  const complete =
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.count !== null &&
        row.mdCount != null &&
        row.nonMdCount != null &&
        !row.withheld &&
        !row.pooled,
    );
  const md = complete ? rows.reduce((sum, row) => sum + row.mdCount!, 0) : null;
  const total = complete ? rows.reduce((sum, row) => sum + row.count!, 0) : null;
  const ratio = md && complete ? rows.reduce((sum, row) => sum + row.nonMdCount!, 0) / md : null;
  const value = (row: LandscapePoint) =>
    row.count === null || row.withheld ? null : (row.value ?? null);
  const ranked = rows
    .filter((row) => !isUnknownCategory(row.label))
    .sort((a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity));
  const tier = (row: LandscapePoint) =>
    row.value! <= ratio! ? "low" : row.value! <= ratio! * 1.3 ? "medium" : "high";
  const tiers = (["low", "medium", "high"] as const).map((level) => ({
    level,
    partners:
      ratio === null
        ? []
        : ranked.filter((row) => value(row) !== null && row.mdCount != null && tier(row) === level),
  }));
  const average = ratio === null ? t("hidden") : ratioText(ratio);
  return (
    <Panel title={t("panels.mdRatio")} className={className}>
      <div className="grid min-w-0 gap-3">
        <PanelMetrics
          items={[
            {
              key: "directors",
              label: t("md.directors"),
              value: md === null ? t("hidden") : counts.format(md),
            },
            {
              key: "headcount",
              label: t("metric.headcount"),
              value: total === null ? t("hidden") : counts.format(total),
            },
            {
              key: "average",
              label: t("md.average"),
              value: average,
              detail: t("md.averageDetail"),
            },
          ]}
        />
        <RankedBars
          title={t("panels.mdRatio")}
          rows={ranked.map((row) => ({ label: row.label, value: value(row), text: t("hidden") }))}
          unit="ratio"
          sort={false}
          limit={Infinity}
          metricLabel={ratio === null ? t("md.metric") : t("md.benchmark", { ratio: average })}
          reference={ratio ?? undefined}
        />
        {ratio !== null && (
          <ul className="grid gap-2" aria-label={t("md.tiers")}>
            {tiers
              .filter((group) => group.partners.length > 0)
              .map((group) => (
                <li key={group.level} className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className="betty-chip"
                    data-tone={
                      group.level === "low" ? "good" : group.level === "medium" ? "watch" : "risk"
                    }
                  >
                    {t(`md.${group.level}`)}
                  </span>
                  <span className={NOTE}>
                    {group.partners
                      .map((row) =>
                        t("md.partner", {
                          partner: row.label,
                          count: row.mdCount!,
                          total: counts.format(row.count!),
                        }),
                      )
                      .join(", ")}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
