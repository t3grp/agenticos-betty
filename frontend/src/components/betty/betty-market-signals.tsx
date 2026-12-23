"use client";

import type { ReactNode } from "react";
import type { MarketData } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import { rankRows, ratePercent, talentFlow, type RankedRow } from "@/lib/betty/market-view";
import { BettyMetrics } from "./betty-charts";
import { MarketEmpty } from "./betty-market-empty";
import { MarketNetFlow } from "./betty-market-flow";
import { MarketCard, MarketRanked, useMarketText, type RankedProps } from "./betty-market-parts";

/** Every slice this tab draws. */
const SIGNAL_SLICES = [
  "countryMetrics",
  "talentFlow",
  "rankedSignals",
  "competitorWatch",
  "tensionScores",
  "sentiment",
  "glassdoorEmployeeViews",
];

type Props = { data: MarketData; country: string };

function SourceSection({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="grid min-w-0 gap-3">
      <h2 className="border-b border-[var(--betty-border)] pb-1.5 text-xs font-semibold text-[var(--betty-text-muted)]">
        {title}
      </h2>
      <p className="max-w-2xl text-[13px] leading-[18px] text-[var(--betty-text-muted)]">{lead}</p>
      <div className="grid min-w-0 gap-4">{children}</div>
    </section>
  );
}

/** Talent Flow & Sentiment: every figure under the source it comes from. */
export function MarketSignals({ data, country }: Props) {
  const { t, country: name, withheld } = useMarketText();
  const { slices } = data;
  const place = { country: name(country) };
  const ranked = (type: string) =>
    rankRows(
      (slices.rankedSignals ?? []).filter((row) => row.values.signal_type === type),
      "label",
      { field: "value_count" },
    );
  const { net } = talentFlow(slices.talentFlow ?? []);
  const plain = (item: RankedRow) => item.label;
  const panel = (
    key: "skills" | "schools" | "titles" | "competitors" | "tension" | "sentiment" | "segments",
    metricLabel: string,
    rows: RankedRow[],
    options: Partial<RankedProps> = {},
  ) => {
    const title = t(`signals.${key}`, place);
    return rows.length > 0 ? (
      <MarketCard key={key} title={title}>
        <MarketRanked
          label={title}
          metricLabel={metricLabel}
          rows={rows}
          name={plain}
          {...options}
        />
      </MarketCard>
    ) : null;
  };
  const movement = [
    panel("skills", t("metrics.employees"), ranked("skill")),
    panel("schools", t("metrics.employees"), ranked("school")),
    panel("titles", t("metrics.employees"), ranked("title")),
    panel(
      "competitors",
      t("metrics.moved"),
      rankRows(slices.competitorWatch ?? [], "competitor_name", { field: "demand_overlap_count" }),
    ),
    panel(
      "tension",
      t("metrics.score"),
      rankRows(slices.tensionScores ?? [], "skill_category", {
        field: "tension_score",
        kind: "value",
      }),
      { max: 100 },
    ),
  ].filter(Boolean);
  const sentiment = panel(
    "sentiment",
    t("metrics.respondents"),
    rankRows(slices.sentiment ?? [], "metric_label", { field: "metric_value", kind: "rate" }),
    { max: 100, unit: "percent" },
  );
  const segments = panel(
    "segments",
    t("metrics.reviews"),
    rankRows(slices.glassdoorEmployeeViews ?? [], "job_title", { field: "review_count" }),
    { name: (item) => item.label },
  );
  const linkedin = Boolean(slices.countryMetrics?.length) || net.length > 0 || movement.length > 0;
  if (!linkedin && !sentiment && !segments) {
    const policy = withheld(...SIGNAL_SLICES);
    return policy ? (
      <MarketEmpty title={policy} />
    ) : (
      <MarketEmpty title={t("signals.empty")}>{t("signals.emptyDetail", place)}</MarketEmpty>
    );
  }
  return (
    <>
      {linkedin ? (
        <SourceSection title={t("signals.linkedin", place)} lead={t("signals.linkedinLead", place)}>
          <Snapshot data={data} />
          {net.length > 0 ? (
            <MarketCard title={t("signals.net", place)}>
              <MarketNetFlow net={net} />
            </MarketCard>
          ) : null}
          {movement}
        </SourceSection>
      ) : null}
      {sentiment ? (
        <SourceSection title={t("signals.survey")} lead={t("signals.surveyLead", place)}>
          {sentiment}
        </SourceSection>
      ) : null}
      {segments ? (
        <SourceSection title={t("signals.glassdoor")} lead={t("signals.glassdoorLead", place)}>
          {segments}
        </SourceSection>
      ) : null}
    </>
  );
}

function Snapshot({ data }: { data: MarketData }) {
  const { t, figure, number } = useMarketText();
  const row = data.slices.countryMetrics?.[0];
  if (!row) return null;
  const count = (field: string) => marketNumber(row, field, true);
  const [employees, hires, departures] = [
    count("employee_count"),
    count("hire_count"),
    count("departure_count"),
  ];
  const experience = marketNumber(row, "median_experience_years");
  const attrition = ratePercent(row, "attrition_rate");
  return (
    <BettyMetrics
      items={[
        {
          key: "employees",
          label: t("kpis.employees"),
          value: figure(row, "employee_count"),
          detail:
            experience === null
              ? t("signals.headcount")
              : t("signals.experience", { years: number(experience, "score") }),
        },
        {
          key: "hires",
          label: t("signals.hires"),
          value: figure(row, "hire_count"),
          detail:
            employees && hires !== null
              ? t("signals.hiresShare", { share: number((hires / employees) * 100, "percent") })
              : t("signals.joined"),
        },
        {
          key: "attrition",
          label: t("signals.attrition"),
          value: attrition === null ? figure(row, "attrition_rate") : number(attrition, "percent"),
          detail:
            departures === null
              ? t("signals.attritionShare")
              : t("signals.left", { count: departures }),
        },
        {
          key: "openJobs",
          label: t("kpis.openJobs"),
          value: figure(row, "open_job_count"),
          detail: t("kpis.openJobsDetail"),
        },
        {
          key: "net",
          label: t("workforce.net"),
          value: figure(row, "net_change", "signed"),
          detail:
            hires === null || departures === null
              ? t("workforce.netShort")
              : t("workforce.netDetail", { hires: number(hires), departures: number(departures) }),
        },
      ]}
    />
  );
}
