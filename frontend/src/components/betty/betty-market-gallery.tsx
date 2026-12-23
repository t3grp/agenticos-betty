"use client";

import type { ReactNode } from "react";
import type { MarketData, MarketRow } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import {
  rankRows,
  ratePercent,
  reviewScore,
  reviewSegment,
  sectorDemand,
  talentFlow,
  type FlowSide,
  type RankedRow,
  type TalentFlow,
} from "@/lib/betty/market-view";
import { BettyBars, BettyMetrics } from "./betty-charts";
import { MarketSankey } from "./betty-market-charts";
import { MarketCard, MarketRanked, useMarketText, type MarketUnit } from "./betty-market-parts";
import { MarketReviewTable } from "./betty-market-review-table";
import { BettyState } from "./betty-state";

type Props = { data: MarketData; country: string };

/** Every chart in one two-column gallery, in betty-next's order. A chart without figures says why. */
export function MarketGallery({ data, country }: Props) {
  const { t, country: name, sector, withheld } = useMarketText();
  const { slices } = data;
  const signals = (type: string) =>
    bars(
      rankRows(
        (slices.rankedSignals ?? []).filter((row) => row.values.signal_type === type),
        "label",
        { field: "value_count" },
      ).slice(0, 10),
    );
  const metrics = slices.countryMetrics?.[0];
  const reviews = reviewSegment(slices.glassdoorCountries, country, "all");
  const views = slices.glassdoorEmployeeViews ?? [];
  const flow = talentFlow(slices.talentFlow ?? [], 8);
  const competitors = rankRows(slices.competitorWatch ?? [], "competitor_name", {
    field: "demand_overlap_count",
  });
  const survey = rankRows(slices.sentiment ?? [], "metric_label", {
    field: "metric_value",
    kind: "rate",
  });
  const answers = (topic: string) =>
    surveyAnswers(survey.filter((item) => item.row.values.sentiment_topic === topic));
  const tension = rankRows(slices.tensionScores ?? [], "skill_category", {
    field: "tension_score",
    kind: "value",
  });
  const sectors = sectorDemand(slices.sectorPulse ?? []).slice(0, 5);
  /** Small role groups arrive as one pooled row without a sector, so no sector total holds them. */
  const pooled = (slices.sectorPulse ?? []).some((row) => row.values._pooled === true);
  /** `from` names the slices a chart draws. Without it the chart has no source to withhold. */
  const charts: { key: string; group: string; from?: string[]; body: ReactNode }[] = [
    {
      key: "flow",
      group: "competitors",
      from: ["talentFlow"],
      body:
        flow.gained.total + flow.lost.total > 0 ? (
          <GalleryFlow flow={flow} country={country} />
        ) : null,
    },
    { key: "flowByJob", group: "competitors", body: null },
    { key: "skills", group: "skills", from: ["rankedSignals"], body: signals("skill") },
    { key: "schools", group: "skills", from: ["rankedSignals"], body: signals("school") },
    { key: "titles", group: "skills", from: ["rankedSignals"], body: signals("title") },
    {
      key: "snapshot",
      group: "snapshot",
      from: ["countryMetrics"],
      body: metrics ? <Snapshot row={metrics} /> : null,
    },
    {
      key: "jobs",
      group: "snapshot",
      from: ["countryMetrics"],
      body: metrics ? <Jobs data={data} /> : null,
    },
    { key: "preference", group: "brand", from: ["sentiment"], body: answers("hiring_preference") },
    { key: "news", group: "snapshot", body: null },
    { key: "tradeOffs", group: "brand", from: ["sentiment"], body: answers("sacrifice_factor") },
    { key: "reasons", group: "brand", from: ["sentiment"], body: answers("reason_to_move") },
    { key: "openness", group: "brand", from: ["sentiment"], body: answers("job_search_openness") },
    {
      key: "sentiment",
      group: "brand",
      from: ["sentiment"],
      body:
        survey.length > 0 ? (
          <MarketRanked
            label={t("gallery.sentiment.title")}
            metricLabel={t("metrics.respondents")}
            rows={survey}
            name={(item) => item.label}
            unit="percent"
          />
        ) : null,
    },
    {
      key: "pulse",
      group: "brand",
      from: ["glassdoorCountries"],
      body: reviews ? <Pulse data={data} country={country} row={reviews} /> : null,
    },
    {
      key: "segments",
      group: "brand",
      from: ["glassdoorEmployeeViews"],
      body: views.length > 0 ? <MarketReviewTable rows={views} /> : null,
    },
    { key: "dimensions", group: "brand", from: ["glassdoorCountries"], body: null },
    {
      key: "competitors",
      group: "competitors",
      from: ["competitorWatch"],
      body: bars(competitors.slice(0, 8)),
    },
    { key: "monthly", group: "brand", from: ["glassdoorCountries"], body: null },
    { key: "tension", group: "pressure", from: ["tensionScores"], body: bars(tension.slice(0, 8)) },
    {
      key: "brandCompetitors",
      group: "brand",
      from: ["glassdoorCountries", "competitorWatch"],
      body:
        reviews || competitors.length > 0 ? (
          <BrandCompetitors row={reviews} rows={competitors} />
        ) : null,
    },
    {
      key: "sectors",
      group: "pressure",
      from: ["sectorPulse"],
      body:
        sectors.length > 0 ? (
          <>
            {bars(sectors.map((item) => ({ ...item, label: sector(item.label) })))}
            {pooled ? (
              <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                {t("gallery.sectors.partial")}
              </p>
            ) : null}
          </>
        ) : null,
    },
    { key: "matched", group: "skills", body: null },
    { key: "wheel", group: "skills", body: null },
  ];
  return (
    <div className="grid items-start gap-7 md:grid-cols-2">
      {charts.map(({ key, group, from, body }) => (
        <MarketCard
          key={key}
          title={t(`gallery.${key}.title`)}
          description={t(`gallery.${key}.description`)}
          tag={t(`gallery.groups.${group}`)}
        >
          {body ??
            (from && withheld(...from) ? (
              <BettyState kind="empty" title={withheld(...from)!} />
            ) : (
              <BettyState kind="empty" title={t("unavailable")}>
                {t(`gallery.${key}.empty`, { country: name(country) })}
              </BettyState>
            ))}
        </MarketCard>
      ))}
    </div>
  );
}

function bars(rows: readonly RankedRow[], unit: MarketUnit = "count"): ReactNode {
  return rows.length > 0 ? <GalleryBars rows={rows} unit={unit} /> : null;
}

/** One survey figure is a number, not a one-bar chart. */
function surveyAnswers(rows: readonly RankedRow[]): ReactNode {
  return rows.length === 1 ? <SurveyFigure item={rows[0]!} /> : bars(rows.slice(0, 8), "percent");
}

function GalleryBars({ rows, unit }: { rows: readonly RankedRow[]; unit: MarketUnit }) {
  const { t, number } = useMarketText();
  const text = (item: RankedRow) =>
    `${item.pooled ? t("pooled") : item.label}: ${item.value === null ? t("hidden") : number(item.value, unit)}`;
  const shown = rows.filter((item) => item.value !== null);
  const hidden = rows.filter((item) => item.value === null);
  return (
    <>
      {shown.length > 0 ? (
        <BettyBars
          label={shown.map(text).join(", ")}
          rows={shown.map((item) => ({
            label: item.pooled ? t("pooled") : item.label,
            value: item.value,
          }))}
          series={[{ key: "value", name: t("value") }]}
          format={(value) => number(value, unit)}
          height={Math.max(192, shown.length * 38 + 40)}
        />
      ) : null}
      {hidden.map((item) => (
        <p key={item.row.key} className="text-xs text-[var(--betty-text-muted)]">
          {text(item)}
        </p>
      ))}
    </>
  );
}

function SurveyFigure({ item }: { item: RankedRow }) {
  const { t, number } = useMarketText();
  return (
    <BettyMetrics
      items={[
        {
          key: item.row.key,
          label: item.label,
          value: item.value === null ? t("hidden") : number(item.value, "percent"),
          detail: t("gallery.surveyShare"),
        },
      ]}
    />
  );
}

function GalleryFlow({ flow, country }: { flow: TalentFlow; country: string }) {
  const { t, number, country: name } = useMarketText();
  const sides = [
    { key: "gained", side: flow.gained },
    { key: "lost", side: flow.lost },
  ] as const;
  return (
    <div className="grid min-w-0 gap-4">
      <BettyMetrics
        items={sides.map(({ key, side }) => ({
          key,
          label: t(`gallery.flow.${key}`),
          value: number(side.total),
          detail: t(`gallery.flow.details.${key}`),
        }))}
      />
      {sides.map(({ key, side }) =>
        side.total > 0 ? <FlowCohort key={key} side={side} kind={key} /> : null,
      )}
      <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
        {t("gallery.flow.note", { country: name(country) })}{" "}
        {flow.withheld ? t("flow.withheld") : null}
      </p>
    </div>
  );
}

function FlowCohort({ side, kind }: { side: FlowSide; kind: "gained" | "lost" }) {
  const { t, number } = useMarketText();
  const entries = side.entries.map((entry) => ({
    count: entry.count,
    name: entry.employers > 1 ? t("flow.others", { count: entry.employers }) : entry.name,
  }));
  return (
    <div className="min-w-0">
      <MarketSankey
        label={t(`gallery.flow.charts.${kind}`, { count: number(side.total) })}
        hub={t("gallery.flow.company")}
        entries={entries}
        inbound={kind === "gained"}
      />
      <details className="mt-2 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
        <summary className="cursor-pointer pointer-coarse:py-3">
          {t(`gallery.flow.lists.${kind}`, {
            groups: entries.length,
            count: number(side.total),
          })}
        </summary>
        <ul className="mt-2 grid gap-1">
          {entries.map((entry) => (
            <li key={entry.name} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{entry.name}</span>
              <span className="shrink-0 tabular-nums">
                {t(kind === "gained" ? "flow.hiredCount" : "flow.departedCount", {
                  count: number(entry.count),
                })}{" "}
                · {number((entry.count / side.total) * 100, "percent")}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Snapshot({ row }: { row: MarketRow }) {
  const { t, figure, number } = useMarketText();
  const rate = (field: string, signed = false) => {
    const value = ratePercent(row, field);
    if (value === null) return figure(row, field);
    return `${signed && value > 0 ? "+" : ""}${number(value, "percent")}`;
  };
  return (
    <BettyMetrics
      items={[
        { key: "employees", value: figure(row, "employee_count") },
        { key: "openJobs", value: figure(row, "open_job_count") },
        { key: "hires", value: figure(row, "hire_count") },
        { key: "attrition", value: rate("attrition_rate") },
        { key: "growth", value: rate("one_year_growth_rate", true) },
        { key: "net", value: figure(row, "net_change", "signed") },
      ].map((item) => ({
        ...item,
        label: t(`gallery.snapshot.${item.key}`),
        detail: t(`gallery.snapshot.details.${item.key}`),
      }))}
    />
  );
}

function Jobs({ data }: { data: MarketData }) {
  const { t, figure, number } = useMarketText();
  const sum = (rows: readonly MarketRow[] | undefined, field: string) =>
    (rows ?? []).reduce((total, row) => total + (marketNumber(row, field, true) ?? 0), 0);
  const ai = sum(
    data.slices.rankedSignals?.filter(
      (row) =>
        row.values.signal_type === "skill" &&
        /\bai\b|artificial intelligence|machine learning|genai/i.test(String(row.values.label)),
    ),
    "value_count",
  );
  const overlap = sum(data.slices.competitorWatch, "demand_overlap_count");
  return (
    <BettyMetrics
      items={[
        {
          key: "openJobs",
          label: t("kpis.openJobs"),
          value: figure(data.slices.countryMetrics?.[0], "open_job_count"),
          detail: t("kpis.openJobsDetail"),
        },
        {
          key: "ai",
          label: t("gallery.jobs.ai"),
          value: ai > 0 ? number(ai) : t("missing"),
          detail: t(ai > 0 ? "gallery.jobs.aiDetail" : "gallery.jobs.aiNone"),
        },
        {
          key: "overlap",
          label: t("gallery.jobs.overlap"),
          value: overlap > 0 ? number(overlap) : t("missing"),
          detail: t("gallery.jobs.overlapDetail"),
        },
        {
          key: "employment",
          label: t("gallery.jobs.employment"),
          value: t("missing"),
          detail: t("gallery.jobs.employmentNone"),
        },
      ]}
    />
  );
}

function Pulse({ data, country, row }: Props & { row: MarketRow }) {
  const { t, locale, figure, rating, number } = useMarketText();
  const overall = reviewScore(row, "overall").average;
  const month = (field: string) => {
    const date = new Date(`${String(row.values[field] ?? "").slice(0, 7)}-01T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? null
      : new Intl.DateTimeFormat(locale, {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(date);
  };
  const [first, last] = [month("earliest_review_date"), month("latest_review_date")];
  const gap = (value: number | null) => {
    if (value === null || overall === null) return undefined;
    const difference = Math.round(value * 10) / 10 - Math.round(overall * 10) / 10;
    if (Math.abs(difference) < 0.05) return t("gallery.pulse.level");
    return t(difference < 0 ? "gallery.pulse.below" : "gallery.pulse.above", {
      gap: number(Math.abs(difference), "score"),
    });
  };
  const subRating = (field: "work_life_balance" | "senior_leadership") => {
    const { average } = reviewScore(row, field);
    return {
      key: field,
      label: t(`scores.${field}`),
      value: rating(average),
      detail: gap(average),
    };
  };
  const [current, former] = (["current", "former"] as const).map((segment) =>
    data.slices.glassdoorCountries?.find(
      (item) => item.values.country_code === country && item.values.segment === segment,
    ),
  );
  const totals = [
    {
      key: "reviews",
      label: t("metrics.reviews"),
      value: figure(row, "review_count"),
      detail: first && last ? t("gallery.pulse.period", { first, last }) : undefined,
    },
    {
      key: "overall",
      label: t("pulse.overallRating"),
      value: rating(overall),
      detail:
        current && former
          ? t("gallery.pulse.employees", {
              current: figure(current, "review_count"),
              former: figure(former, "review_count"),
            })
          : undefined,
    },
  ];
  const titles = rankRows(data.slices.glassdoorEmployeeViews ?? [], "job_title", {
    field: "review_count",
  });
  return (
    <div className="grid min-w-0 gap-4">
      <div>
        <BettyMetrics items={totals} />
        <BettyMetrics items={[subRating("work_life_balance"), subRating("senior_leadership")]} />
      </div>
      {titles.length > 0 ? (
        <MarketRanked
          label={t("gallery.pulse.titles")}
          heading
          metricLabel={t("metrics.reviews")}
          rows={titles}
          name={(item) => item.label}
          limit={8}
        />
      ) : null}
    </div>
  );
}

/** Two measures on two scales: the rating is a figure, never a bar beside people counts. */
function BrandCompetitors({
  row,
  rows,
}: {
  row: MarketRow | undefined;
  rows: readonly RankedRow[];
}) {
  const { t, rating } = useMarketText();
  const { average, count } = reviewScore(row, "overall");
  return (
    <div className="grid min-w-0 gap-4">
      {row ? (
        <BettyMetrics
          items={[
            {
              key: "rating",
              label: t("gallery.brandCompetitors.rating"),
              value: rating(average),
              detail: count === null ? undefined : t("gallery.brandCompetitors.reviews", { count }),
            },
          ]}
        />
      ) : null}
      {rows.length > 0 ? (
        <MarketRanked
          label={t("competitors.chart")}
          heading
          metricLabel={t("metrics.people")}
          rows={rows}
          name={(item) => item.label}
          limit={8}
        />
      ) : null}
    </div>
  );
}
