"use client";

import type { MarketData } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import { directionKey } from "@/lib/betty/market-labels";
import { rankRows, ratePercent, reviewScore, reviewSegment } from "@/lib/betty/market-view";
import { BettyBars, BettyMetrics } from "./betty-charts";
import { MarketBenchmark, MarketReviewPulse } from "./betty-market-review-panels";
import { MarketTalentFlow } from "./betty-market-flow";
import {
  MarketCard,
  MarketEvidence,
  MarketRanked,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";

type Props = { data: MarketData; country: string };

export function MarketOverview({ data, country }: Props) {
  const { slices } = data;
  const sentiment = rankRows(slices.sentiment ?? [], "metric_label", {
    field: "metric_value",
    kind: "rate",
  });
  return (
    <>
      <KeyFigures data={data} country={country} />
      <Workforce data={data} />
      <EmployerFlow data={data} country={country} />
      {sentiment.length > 0 || slices.competitorWatch?.length ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <JobSeekers rows={sentiment} />
          <Competitors data={data} />
        </div>
      ) : null}
      <MarketReviewPulse data={data} country={country} />
      <MarketBenchmark data={data} country={country} />
      <Tension data={data} />
    </>
  );
}

function KeyFigures({ data, country }: Props) {
  const { t, locale, figure, number, rating, country: name, withheld } = useMarketText();
  const { slices } = data;
  const has = (slice: string) => (slices[slice]?.length ?? 0) > 0;
  const metrics = slices.countryMetrics?.[0];
  const { average, count } = reviewScore(
    reviewSegment(slices.glassdoorCountries, country, "all"),
    "overall",
  );
  const attrition = ratePercent(metrics, "attrition_rate");
  const departures = metrics ? marketNumber(metrics, "departure_count", true) : null;
  const families = [
    has("countryMetrics") || has("workforceTrend") ? "headcount" : null,
    has("talentFlow") || has("competitorWatch") ? "flow" : null,
    has("glassdoorSegments") || has("glassdoorEmployeeViews") ? "reviews" : null,
    has("sentiment") ? "sentiment" : null,
    has("tensionScores") ? "tension" : null,
  ].filter((family) => family !== null);
  const cards = [
    {
      key: "employees",
      value: figure(metrics, "employee_count"),
      detail: t("kpis.employeesDetail"),
      from: "countryMetrics",
    },
    {
      key: "openJobs",
      value: figure(metrics, "open_job_count"),
      detail: t("kpis.openJobsDetail"),
      from: "countryMetrics",
    },
    {
      key: "attrition",
      value: attrition === null ? figure(metrics, "attrition_rate") : number(attrition, "percent"),
      detail:
        departures === null
          ? t("kpis.attritionShare")
          : t("kpis.attritionDetail", { count: departures }),
      from: "countryMetrics",
    },
    {
      key: "rating",
      value: rating(average),
      detail: count === null ? t("kpis.ratingAverage") : t("kpis.ratingDetail", { count }),
      from: "glassdoorCountries",
    },
  ];
  // Betty-next writes the list without a comma before "and".
  const list = new Intl.ListFormat(locale === "en" ? "en-GB" : locale);
  return (
    <section aria-label={t("kpis.label", { country: name(country) })} className="grid gap-3">
      {families.length > 0 ? (
        <p className="max-w-2xl text-sm">
          {t("coverage", {
            country: name(country),
            families: list.format(families.map((family) => t(`families.${family}`))),
          })}
        </p>
      ) : null}
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ key, value, detail, from }) => {
          const missing = value === t("unavailable");
          const gap = t(withheld(from) ? "withheld" : "unavailable");
          return (
            <div key={key} className="betty-panel flex flex-col gap-1">
              <dt className="flex min-h-6 items-start justify-between gap-3 text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
                {t(`kpis.${key}`)}
                {missing ? <span className="betty-chip">{gap}</span> : null}
              </dt>
              <dd className="text-2xl font-semibold tabular-nums">{missing ? gap : value}</dd>
              {missing ? null : (
                <dd className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                  {detail}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function Workforce({ data }: { data: MarketData }) {
  const { t, number, figure } = useMarketText();
  const trend = data.slices.workforceTrend?.[0];
  const locations = rankRows(data.slices.workforceLocations ?? [], "location_name", {
    field: "employee_count",
  });
  const byLocation = locations.length > 1;
  if (!trend && locations.length === 0) return null;
  const hires = trend ? marketNumber(trend, "hire_count", true) : null;
  const departures = trend ? marketNumber(trend, "departure_count", true) : null;
  const growth = (field: string) => {
    const value = ratePercent(trend, field, "ratio");
    if (value === null) return figure(trend, field);
    return `${value > 0 ? "+" : ""}${number(value, "percent")}`;
  };
  return (
    <MarketCard
      title={t(byLocation ? "workforce.titleLocations" : "workforce.title")}
      description={t("workforce.description")}
      tag={t("snapshotTag")}
      tone="info"
    >
      {trend ? (
        <>
          <BettyMetrics
            items={[
              {
                key: "net",
                label: t("workforce.net"),
                value: figure(trend, "net_change", "signed"),
                detail:
                  hires === null || departures === null
                    ? t("workforce.netShort")
                    : t("workforce.netDetail", {
                        hires: number(hires),
                        departures: number(departures),
                      }),
              },
              {
                key: "six",
                label: t("workforce.sixMonths"),
                value: growth("six_month_growth_rate"),
                detail: t("workforce.change"),
              },
              {
                key: "twelve",
                label: t("workforce.twelveMonths"),
                value: growth("one_year_growth_rate"),
                detail: t("workforce.change"),
              },
            ]}
          />
          {hires !== null || departures !== null ? (
            <div className="grid gap-3">
              <h3 className="text-xs font-medium text-[var(--betty-text-muted)]">
                {t("workforce.movement")}
              </h3>
              <BettyBars
                label={t("workforce.movementLabel", {
                  hires: figure(trend, "hire_count"),
                  departures: figure(trend, "departure_count"),
                })}
                rows={[
                  { label: t("workforce.hires"), value: hires },
                  { label: t("workforce.departures"), value: departures },
                ]}
                series={[{ key: "value", name: t("workforce.people") }]}
                format={(value) => number(value)}
                height={192}
              />
            </div>
          ) : null}
        </>
      ) : null}
      {byLocation ? (
        <MarketRanked
          label={t("workforce.byLocation")}
          heading
          metricLabel={t("metrics.employees")}
          rows={locations}
          name={(item) => item.label}
          limit={8}
        />
      ) : null}
    </MarketCard>
  );
}

function EmployerFlow({ data, country }: Props) {
  const { t, figure } = useMarketText();
  const rows = data.slices.talentFlow ?? [];
  if (rows.length === 0) return null;
  return (
    <MarketCard title={t("flow.title")} description={t("flow.description")}>
      <MarketTalentFlow data={data} country={country} />
      <MarketEvidence summary={t("evidence.employers", { count: rows.length })}>
        <MarketTable
          label={t("flow.table")}
          headers={[
            t("flow.employer"),
            t("flow.direction"),
            t("metrics.moved"),
            t("flow.netChange"),
          ]}
          rows={rows.map((row) => {
            const direction = directionKey(row.values.flow_direction);
            return {
              key: row.key,
              cells: [
                row.values._pooled === true ? t("pooled") : String(row.values.company_name ?? ""),
                direction ? t(`flow.${direction}`) : t("unavailable"),
                figure(row, "flow_count"),
                figure(row, "net_change", "signed"),
              ],
            };
          })}
        />
      </MarketEvidence>
    </MarketCard>
  );
}

function JobSeekers({ rows }: { rows: ReturnType<typeof rankRows> }) {
  const { t } = useMarketText();
  if (rows.length === 0) return null;
  return (
    <MarketCard title={t("jobSeekers.title")} description={t("jobSeekers.description")}>
      <MarketRanked
        label={t("jobSeekers.title")}
        metricLabel={t("metrics.respondents")}
        rows={rows}
        name={(item) => item.label}
        unit="percent"
        max={100}
      />
    </MarketCard>
  );
}

function Competitors({ data }: { data: MarketData }) {
  const { t, locale, figure, number } = useMarketText();
  const rows = data.slices.competitorWatch ?? [];
  const ranked = rankRows(rows, "competitor_name", { field: "demand_overlap_count" });
  if (rows.length === 0) return null;
  const latest = rows
    .map((row) => String(row.values.as_of_date ?? "").slice(0, 10))
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort()
    .at(-1);
  const month =
    latest &&
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${latest}T00:00:00Z`),
    );
  return (
    <MarketCard
      title={month ? t("competitors.titleAsOf", { month }) : t("competitors.title")}
      description={t("competitors.description")}
    >
      <MarketRanked
        label={t("competitors.chart")}
        metricLabel={t("metrics.people")}
        rows={ranked}
        name={(item) => item.label}
      />
      <MarketEvidence summary={t("evidence.competitors", { count: rows.length })}>
        <MarketTable
          label={t("competitors.table")}
          headers={[t("competitors.name"), t("metrics.moved"), t("competitors.share")]}
          rows={rows.map((row) => {
            const share = ratePercent(row, "talent_flow_share");
            return {
              key: row.key,
              cells: [
                row.values._pooled === true
                  ? t("pooled")
                  : String(row.values.competitor_name ?? ""),
                figure(row, "demand_overlap_count"),
                share === null ? figure(row, "talent_flow_share") : number(share, "percent"),
              ],
            };
          })}
        />
      </MarketEvidence>
    </MarketCard>
  );
}

function Tension({ data }: { data: MarketData }) {
  const { t, category } = useMarketText();
  const rows = rankRows(data.slices.tensionScores ?? [], "skill_category", {
    field: "tension_score",
    kind: "value",
  });
  if (rows.length === 0) return null;
  const horizonOf = (item: (typeof rows)[number]) => String(item.row.values.action_horizon ?? "");
  return (
    <MarketCard
      title={t("tension.title")}
      description={t("tension.description")}
      tag={t("tension.tag")}
    >
      <MarketRanked
        label={t("tension.chart")}
        metricLabel={t("metrics.score")}
        rows={rows}
        name={(item) => item.label}
        max={100}
      />
      <ul aria-label={t("tension.horizons")} className="grid gap-2">
        {[...new Set(rows.map(horizonOf))].map((horizon) => (
          <li key={horizon} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="betty-chip" data-tone="soft">
              {horizon ? category(horizon) : t("unavailable")}
            </span>
            <span className="text-[var(--betty-text-muted)]">
              {rows
                .filter((item) => horizonOf(item) === horizon)
                .map((item) => item.label)
                .join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </MarketCard>
  );
}
