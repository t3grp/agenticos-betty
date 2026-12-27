"use client";

import type { MarketData } from "@/lib/betty/market";
import { marketNumber, REVIEW_COUNTRIES } from "@/lib/betty/market";
import {
  MIN_SCORE_COUNT,
  MIN_SEGMENT_COUNT,
  quarterTrend,
  rankRows,
  reviewScore,
  reviewSegment,
  SCORE_FIELDS,
} from "@/lib/betty/market-view";
import { BettyBarList, BettyBars, BettyMetrics } from "./betty-charts";
import { MarketLines } from "./betty-market-charts";
import {
  MarketCard,
  MarketEvidence,
  MarketNote,
  MarketRanked,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";

type Props = { data: MarketData; country: string };

/** Ratings and review counts by employee segment. `totals` adds the strip the Overview already states. */
export function MarketReviewPulse({ data, country, totals }: Props & { totals?: boolean }) {
  const { t, country: name, figure, rating } = useMarketText();
  const views = data.slices.glassdoorEmployeeViews ?? [];
  const segments = data.slices.glassdoorCountries;
  const all = reviewSegment(segments, country, "all");
  if (!all && views.length === 0) return null;
  const overall = reviewScore(all, "overall").average;
  const segmentRow = (segment: string) =>
    segments?.find((row) => row.values.country_code === country && row.values.segment === segment);
  const ratings = rankRows(views, "job_title", {
    field: "average_overall_rating",
    kind: "value",
    countField: "review_count",
  });
  const counts = rankRows(views, "job_title", { field: "review_count" });
  return (
    <MarketCard
      title={t("pulse.title")}
      description={t(totals ? "pulse.descriptionTotals" : "pulse.description")}
      tag={t("aggregateTag")}
    >
      {all && totals ? (
        <BettyMetrics
          items={[
            {
              key: "reviews",
              label: t("metrics.reviews"),
              value: figure(all, "review_count"),
              detail: t("pulse.reviewsDetail"),
            },
            {
              key: "rating",
              label: t("pulse.average"),
              value: rating(overall),
              detail: t("pulse.averageDetail"),
            },
            {
              key: "current",
              label: t("tenure.current"),
              value: figure(segmentRow("current"), "review_count"),
              detail: t("pulse.currentDetail"),
            },
            {
              key: "former",
              label: t("tenure.former"),
              value: figure(segmentRow("former"), "review_count"),
              detail: t("pulse.formerDetail"),
            },
          ]}
        />
      ) : null}
      {views.length > 0 ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <MarketRanked
            label={t("pulse.ratings")}
            heading
            metricLabel={
              overall === null ? t("pulse.outOf") : t("pulse.marker", { rating: rating(overall) })
            }
            rows={ratings}
            name={(item) => item.label}
            unit="score"
            max={5}
            reference={
              overall === null ? undefined : { value: overall, label: t("pulse.overallRating") }
            }
          />
          <MarketRanked
            label={t("pulse.counts")}
            heading
            metricLabel={t("metrics.reviews")}
            rows={counts}
            name={(item) => item.label}
          />
        </div>
      ) : (
        <MarketNote title={t("pulse.noSegments")}>
          {t("pulse.noSegmentsDetail", { country: name(country) })}
        </MarketNote>
      )}
    </MarketCard>
  );
}

export function MarketSubScores({ data }: { data: MarketData }) {
  const { t, country: name, figure, score, number } = useMarketText();
  const rows = REVIEW_COUNTRIES.flatMap((code) => {
    const row = reviewSegment(data.slices.glassdoorCountries, code, "all");
    return row ? [{ code, row }] : [];
  });
  if (rows.length === 0) return null;
  const headers = SCORE_FIELDS.map((field) => t(`scores.${field}`));
  return (
    <MarketCard
      title={t("subScores.title")}
      description={t("subScores.description", { minimum: MIN_SCORE_COUNT })}
      tag={t("aggregateTag")}
    >
      <BettyBars
        label={t("subScores.title")}
        rows={SCORE_FIELDS.map((field) => ({
          label: t(`scores.${field}`),
          ...Object.fromEntries(
            rows.map(({ code, row }) => [code, reviewScore(row, field).average]),
          ),
        }))}
        series={rows.map(({ code }) => ({ key: code, name: name(code) }))}
        format={(value) => number(value, "score")}
        max={5}
        height={384}
      />
      <MarketEvidence summary={t("evidence.countries", { count: rows.length })}>
        <MarketTable
          label={t("subScores.title")}
          headers={[t("country"), t("metrics.reviews"), ...headers]}
          rows={rows.map(({ code, row }) => ({
            key: code,
            cells: [
              name(code),
              figure(row, "review_count"),
              ...SCORE_FIELDS.map((field) => score(reviewScore(row, field))),
            ],
          }))}
        />
      </MarketEvidence>
    </MarketCard>
  );
}

export function MarketRatingTrend({ data }: { data: MarketData }) {
  const { t, country: name, score } = useMarketText();
  const { quarters, series } = quarterTrend(data.slices.glassdoorComparisonQuarters ?? []);
  const plottable = series.some(
    ({ points }) => points.filter((point) => point.average !== null).length > 1,
  );
  if (!plottable) return null;
  return (
    <MarketCard
      title={t("trend.title")}
      description={t("trend.description", { minimum: MIN_SCORE_COUNT })}
      tag={t("aggregateTag")}
    >
      <MarketLines
        label={t("trend.title")}
        max={5}
        points={quarters.map((label, index) => ({
          label,
          values: series.map(({ points }) => points[index]?.average ?? null),
        }))}
        series={series.map(({ country }) => name(country))}
      />
      <MarketEvidence summary={t("evidence.quarters", { count: quarters.length })}>
        <MarketTable
          label={t("trend.title")}
          headers={[t("trend.quarter"), ...series.map(({ country }) => name(country))]}
          rows={quarters.map((quarter, index) => ({
            key: quarter,
            cells: [quarter, ...series.map(({ points }) => score(points[index]!))],
          }))}
        />
      </MarketEvidence>
    </MarketCard>
  );
}

export function MarketTenureGap({ data, country }: Props) {
  const { t, country: name, number, score } = useMarketText();
  const segments = data.slices.glassdoorCountries;
  const pair = (code: string) => ({
    code,
    current: reviewSegment(segments, code, "current"),
    former: reviewSegment(segments, code, "former"),
  });
  const own = pair(country);
  if (!own.current || !own.former) return null;
  const reviews = (row: typeof own.current) =>
    number(row ? marketNumber(row, "review_count", true) : null);
  const rows = REVIEW_COUNTRIES.map(pair)
    .filter(({ code }) => reviewSegment(segments, code, "all"))
    .flatMap(({ code, current, former }) =>
      SCORE_FIELDS.map((field) => {
        const [now, then] = [reviewScore(current, field), reviewScore(former, field)];
        const cell = (row: typeof current, value: typeof now) =>
          row ? score(value) : t("tenure.tooFew", { minimum: MIN_SEGMENT_COUNT });
        const gap =
          now.average === null || then.average === null
            ? null
            : Math.round((now.average - then.average) * 10) / 10;
        return {
          key: `${code}-${field}`,
          cells: [
            name(code),
            t(`scores.${field}`),
            cell(current, now),
            cell(former, then),
            gap === null
              ? t("unavailable")
              : `${gap > 0 ? "+" : ""}${number(gap === 0 ? 0 : gap, "score")}`,
          ],
        };
      }),
    );
  return (
    <MarketCard
      title={t("tenure.title", { country: name(country) })}
      description={t("tenure.description", {
        current: reviews(own.current),
        former: reviews(own.former),
      })}
      tag={t("aggregateTag")}
    >
      <BettyBars
        label={t("tenure.title", { country: name(country) })}
        rows={SCORE_FIELDS.map((field) => ({
          label: t(`scores.${field}`),
          current: reviewScore(own.current, field).average,
          former: reviewScore(own.former, field).average,
        }))}
        series={[
          { key: "current", name: t("tenure.current") },
          { key: "former", name: t("tenure.former") },
        ]}
        format={(value) => number(value, "score")}
        max={5}
        height={384}
      />
      <MarketEvidence summary={t("evidence.rows", { count: rows.length })}>
        <MarketTable
          label={t("tenure.table")}
          headers={[
            t("country"),
            t("category"),
            t("tenure.current"),
            t("tenure.former"),
            t("tenure.gap"),
          ]}
          rows={rows}
        />
      </MarketEvidence>
    </MarketCard>
  );
}

export function MarketBenchmark({ data, country }: Props) {
  const { t, country: name, figure, score, number } = useMarketText();
  const live = REVIEW_COUNTRIES.flatMap((code) => {
    const row = reviewSegment(data.slices.glassdoorCountries, code, "all");
    return row
      ? [
          {
            row,
            label: t(code === country ? "benchmark.own" : "benchmark.live", {
              country: name(code),
            }),
            own: code === country,
          },
        ]
      : [];
  });
  const others = (data.slices.glassdoorGlobalBenchmark ?? []).map((row) => ({
    row,
    label: name(String(row.values.country_code)),
    own: false,
  }));
  const rows = [...live, ...others];
  const rated = rows
    .flatMap((item) => {
      const value = reviewScore(item.row, "overall").average;
      return value === null ? [] : [{ ...item, value }];
    })
    .sort((a, b) => b.value - a.value);
  if (rated.length === 0) return null;
  const minimum = others[0] ? marketNumber(others[0].row, "min_reviews") : null;
  const title = rated.some((item) => item.own)
    ? t("benchmark.titleOwn", { country: name(country) })
    : t("benchmark.title");
  return (
    <MarketCard
      title={title}
      description={
        minimum === null ? t("benchmark.liveOnly") : t("benchmark.description", { minimum })
      }
      tag={t("benchmark.tag")}
    >
      <BettyBarList
        label={title}
        metricLabel={t("benchmark.average")}
        max={5}
        limit={15}
        format={(value) => number(value, "score")}
        items={rated.map(({ row, label, value, own }) => ({
          key: row.key,
          label,
          value,
          accent: own,
        }))}
      />
      <MarketEvidence summary={t("evidence.countries", { count: rows.length })}>
        <MarketTable
          label={t("benchmark.table")}
          headers={[
            t("country"),
            t("metrics.reviews"),
            ...SCORE_FIELDS.map((field) => t(`scores.${field}`)),
          ]}
          rows={rows.map(({ row, label }) => ({
            key: row.key,
            cells: [
              label,
              figure(row, "review_count"),
              ...SCORE_FIELDS.map((field) => score(reviewScore(row, field))),
            ],
          }))}
        />
      </MarketEvidence>
    </MarketCard>
  );
}
