"use client";

import type { MarketData, MarketRow } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import { isNotStated } from "@/lib/betty/market-labels";
import {
  isHiddenCount,
  notStatedShare,
  postingTotals,
  rankRows,
  type RankedRow,
} from "@/lib/betty/market-view";
import { BettyMetrics } from "./betty-charts";
import {
  MarketCard,
  MarketNote,
  MarketRanked,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";
import { MarketJobAds } from "./betty-market-job-ads";
import { MarketSources } from "./betty-market-sources";
import { MarketEmpty } from "./betty-market-empty";

type Props = { data: MarketData; country: string };
type Panel = {
  key: string;
  title: string;
  description: string;
  rows: readonly RankedRow[];
  name: (item: RankedRow) => string;
};

/** An odd last card takes the full row instead of leaving a hole. */
const fillsRow = (index: number, count: number) => count % 2 === 1 && index === count - 1;

const POSTING_SLICES = [
  "postingKpis",
  "roleFamilyDemand",
  "skillClusterDemand",
  "workArrangementSplit",
  "employmentTypeSplit",
  "skillSignalFlags",
  "postingPriorityFlags",
  "jobStatusSplit",
  "sourceCoverageByType",
  "topHiringCompanies",
  "companySectorSplit",
  "companyCountrySplit",
  "sectorReviewSignals",
  "salaryBands",
  "salaryCoverage",
];

export function MarketPostings({ data, country }: Props) {
  const { t, country: name } = useMarketText();
  const sources = (
    <>
      <MarketJobAds report={data.jobAds} />
      <MarketSources data={data} />
    </>
  );
  if (!POSTING_SLICES.some((slice) => data.slices[slice]?.length)) {
    if (data.slices.sourceConfidence?.length || data.jobSources || data.jobAds) return sources;
    return (
      <MarketEmpty title={t("postings.empty")}>
        {t("postings.emptyDetail", { country: name(country) })}
      </MarketEmpty>
    );
  }
  return (
    <>
      <PostingFigures row={postingTotals(data)} />
      {sources}
      <Demand data={data} />
      <AdvertisedPay data={data} />
      <Employers data={data} />
    </>
  );
}

function PostingFigures({ row }: { row: MarketRow | undefined }) {
  const { t, figure } = useMarketText();
  if (!row) return <MarketNote title={t("postings.noFigures")} />;
  return (
    <BettyMetrics
      items={(
        [
          ["postings", "posting_count"],
          ["companies", "company_count"],
          ["sources", "source_count"],
          ["skills", "skill_count"],
        ] as const
      ).map(([key, field]) => ({
        key,
        label: t(`postings.${key}`),
        value: figure(row, field),
        detail: t(`postings.details.${key}`),
      }))}
    />
  );
}

/** Tagged-posting totals arrive as one row; each tag becomes a bar. */
function flagRows(row: MarketRow | undefined): MarketRow[] {
  if (!row) return [];
  return ["ai", "data", "cloud", "security"].map((flag) => {
    const field = `${flag}_related_postings`;
    return {
      key: flag,
      withheld: isHiddenCount(row, field),
      values: { flag, posting_count: row.values[field] },
    };
  });
}

function Demand({ data }: { data: MarketData }) {
  const { t, category, number } = useMarketText();
  const ranked = (slice: string, field: string) =>
    rankRows(data.slices[slice] ?? [], field, { field: "posting_count" });
  const byCategory = (item: RankedRow) => category(item.label);
  /** Postings that do not state the attribute are a gap in the description, not a bar. */
  const attribute = (key: "arrangement" | "employment" | "status", rows: RankedRow[]): Panel => {
    const gap = notStatedShare(rows);
    const text = t(`postings.descriptions.${key}`);
    return {
      key,
      title: t(`postings.${key}`),
      description: gap
        ? `${text} ${t("postings.notStated", {
            missing: number(gap.missing),
            total: number(gap.total),
            share: number((gap.missing / gap.total) * 100, "percent"),
          })}`
        : text,
      rows: gap ? rows.filter((item) => item.pooled || !isNotStated(item.label)) : rows,
      name: byCategory,
    };
  };
  const panel = (
    key: "families" | "clusters" | "flags" | "priorities" | "coverage",
    rows: RankedRow[],
    name = byCategory,
  ): Panel => ({
    key,
    title: t(`postings.${key}`),
    description: t(`postings.descriptions.${key}`),
    rows,
    name,
  });
  // One category is a single number, not a chart, so those cards are left out.
  const panels = [
    panel("families", ranked("roleFamilyDemand", "role_family")),
    panel("clusters", ranked("skillClusterDemand", "skill_cluster"), (item) => item.label),
    attribute("arrangement", ranked("workArrangementSplit", "work_arrangement")),
    attribute("employment", ranked("employmentTypeSplit", "employment_type")),
    panel(
      "flags",
      rankRows(flagRows(data.slices.skillSignalFlags?.[0]), "flag", { field: "posting_count" }),
      (item) => t(`postings.tags.${item.label}`),
    ),
    panel("priorities", ranked("postingPriorityFlags", "skill_priority")),
    attribute("status", ranked("jobStatusSplit", "job_status")),
    panel("coverage", ranked("sourceCoverageByType", "source_type")),
  ].filter(({ rows }) => rows.length > 1);
  if (panels.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {panels.map((item, index) => (
        <RankedCard
          key={item.key}
          panel={item}
          metricLabel={t("metrics.postings")}
          wide={fillsRow(index, panels.length)}
        />
      ))}
    </div>
  );
}

function RankedCard({
  panel,
  metricLabel,
  wide,
}: {
  panel: Panel;
  metricLabel: string;
  wide?: boolean;
}) {
  return (
    <MarketCard title={panel.title} description={panel.description} wide={wide}>
      <MarketRanked
        label={panel.title}
        metricLabel={metricLabel}
        rows={panel.rows}
        name={panel.name}
      />
    </MarketCard>
  );
}

function AdvertisedPay({ data }: { data: MarketData }) {
  const { t, number, category } = useMarketText();
  const coverage = data.slices.salaryCoverage?.[0];
  const total = coverage ? marketNumber(coverage, "posting_count", true) : null;
  if (!coverage || !total) return null;
  const priced = marketNumber(coverage, "pay_posting_count", true);
  const share =
    priced === null
      ? t("pay.shareHidden")
      : t("pay.share", {
          priced: number(priced),
          total: number(total),
          share: number((priced / total) * 100, "percent"),
        });
  // A band stands for a role only with five priced postings; withheld and pooled rows have none.
  const bands = (data.slices.salaryBands ?? [])
    .flatMap((row) => {
      const count = marketNumber(row, "pay_posting_count", true);
      return row.values._pooled === true || !count ? [] : [{ row, count }];
    })
    .sort((a, b) => b.count - a.count);
  if (bands.length === 0)
    return (
      <MarketNote title={t("pay.empty")}>
        {share} {t("pay.emptyDetail")}
      </MarketNote>
    );
  const pay = (row: MarketRow, field: string) => number(marketNumber(row, field));
  return (
    <MarketCard title={t("pay.title")} description={`${share} ${t("pay.note")}`}>
      <MarketTable
        label={t("pay.title")}
        wrapFirst
        headers={[
          t("roleFamily"),
          t("pay.currency"),
          t("pay.median"),
          t("pay.middle"),
          t("pay.postings"),
        ]}
        rows={bands.map(({ row, count }) => ({
          key: row.key,
          cells: [
            category(String(row.values.role_family ?? "")),
            String(row.values.salary_currency ?? ""),
            pay(row, "pay_median"),
            t("pay.range", { low: pay(row, "pay_p25"), high: pay(row, "pay_p75") }),
            number(count),
          ],
        }))}
      />
    </MarketCard>
  );
}

function Employers({ data }: { data: MarketData }) {
  const { t, sector, country, category, figure } = useMarketText();
  const companies = rankRows(data.slices.topHiringCompanies ?? [], "company_name", {
    field: "posting_count",
  });
  const split = (slice: string, field: string) =>
    rankRows(data.slices[slice] ?? [], field, { field: "company_count" });
  const panels: Panel[] = [
    {
      key: "sector",
      title: t("postings.sector"),
      description: t("postings.sectorDescription"),
      rows: split("companySectorSplit", "company_sector_tag"),
      name: (item: RankedRow) => sector(item.label),
    },
    {
      key: "country",
      title: t("postings.country"),
      description: t("postings.countryDescription"),
      rows: split("companyCountrySplit", "company_country"),
      name: (item: RankedRow) =>
        isNotStated(item.label) ? category(item.label) : country(item.label),
    },
  ].filter(({ rows }) => rows.length > 1);
  const review = data.slices.sectorReviewSignals ?? [];
  const cards = panels.length + (review.length > 0 ? 1 : 0);
  return (
    <>
      {companies.length > 0 ? (
        <RankedCard
          panel={{
            key: "employers",
            title: t("postings.employers"),
            description: t("postings.employersDescription"),
            rows: companies,
            name: (item) => item.label,
          }}
          metricLabel={t("metrics.postings")}
        />
      ) : null}
      {cards > 0 ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {panels.map((item, index) => (
            <RankedCard
              key={item.key}
              panel={item}
              metricLabel={t("postings.companies")}
              wide={fillsRow(index, cards)}
            />
          ))}
          {review.length > 0 ? (
            <MarketCard
              title={t("postings.review")}
              description={t("postings.reviewDescription")}
              wide={fillsRow(cards - 1, cards)}
            >
              <MarketTable
                label={t("postings.review")}
                headers={[t("sector"), t("postings.needsReview"), t("postings.confirmed")]}
                rows={review.map((row) => ({
                  key: row.key,
                  cells: [
                    row.values._pooled === true
                      ? t("pooled")
                      : sector(String(row.values.priority_sector ?? "")),
                    figure(row, "review_required_count"),
                    figure(row, "auto_confirmed_count"),
                  ],
                }))}
              />
            </MarketCard>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
