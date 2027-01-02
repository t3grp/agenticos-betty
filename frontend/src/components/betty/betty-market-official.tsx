"use client";

import { useEffect, useState } from "react";
import { useOfficialStatistics } from "@/hooks/use-official-statistics";
import {
  OFFICIAL_SOURCES,
  officialPeriod,
  type OfficialStatistics,
  type OfficialUnit,
} from "@/lib/betty/official-statistics";
import { sentenceCase } from "@/lib/betty/market-labels";
import { BettyBarList } from "./betty-charts";
import { MarketEmpty } from "./betty-market-empty";
import { MarketCard, MarketNote, MarketTable, useMarketText } from "./betty-market-parts";
import { BettyPageSkeleton, BettyState } from "./betty-state";

type Ready = Extract<OfficialStatistics, { state: "ready" }>;

/** National statistics for one country, apart from the job-posting snapshot. */
export function MarketOfficial({ country }: { country: string }) {
  const { t } = useMarketText();
  const query = useOfficialStatistics(country);
  if (!Object.hasOwn(OFFICIAL_SOURCES, country))
    return <MarketEmpty title={t("official.unsupported")} />;
  if (query.isPending)
    return <BettyPageSkeleton label={t("official.loading")} panels={2} header={false} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState
          kind="error"
          title={t("official.loadError")}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  if (query.data.state === "empty")
    return <MarketEmpty title={t("official.empty")}>{t("official.emptyDetail")}</MarketEmpty>;
  if (query.data.state === "stale") return <Stale />;
  return <Figures key={query.data.expiresAt} data={query.data} country={country} />;
}

function Stale() {
  const { t } = useMarketText();
  return <MarketEmpty title={t("official.stale")}>{t("official.staleDetail")}</MarketEmpty>;
}

function Figures({ data, country }: { data: Ready; country: string }) {
  const { t, locale, number, country: name } = useMarketText();
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, data.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [data.expiresAt]);
  if (expired) return <Stale />;

  const period = (value: string) => {
    const parsed = officialPeriod(value);
    return parsed?.quarter
      ? t("official.quarter", { quarter: parsed.quarter, year: String(parsed.year) })
      : value;
  };
  const figure = (value: number, unit: OfficialUnit) => {
    if (unit === "percent") return number(value, "percent");
    if (unit === "sgd") return t("official.sgd", { value: number(value) });
    if (unit === "per_thousand")
      return t("official.perThousand", {
        value: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value),
      });
    return number(value);
  };
  const source = (href: string, label: string) => (
    <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <>
      <MarketCard
        title={t("official.title", { country: name(country) })}
        description={t("official.detail", { date: date.format(new Date(data.exportedAt)) })}
      >
        {data.figures.length > 0 ? (
          <MarketTable
            label={t("official.title", { country: name(country) })}
            numeric={[1]}
            wrapFirst
            headers={[
              t("official.indicator"),
              t("official.latest"),
              t("official.period"),
              t("official.previous"),
              t("official.publisher"),
            ]}
            rows={data.figures.map((item) => ({
              key: item.key,
              cells: [
                t(`official.series.${item.key}`),
                <span key="value" className="font-semibold tabular-nums">
                  {figure(item.value, item.unit)}
                </span>,
                period(item.period),
                item.previous
                  ? t("official.pair", {
                      value: figure(item.previous.value, item.unit),
                      period: period(item.previous.period),
                    })
                  : t("unavailable"),
                source(item.url, t(`official.publishers.${item.publisher}`)),
              ],
            }))}
          />
        ) : null}
        {data.missing.length > 0 ? (
          <p className="text-xs text-[var(--betty-text-muted)]">
            {t("official.missing", {
              names: new Intl.ListFormat(locale).format(
                data.missing.map((key) => t(`official.series.${key}`)),
              ),
            })}
          </p>
        ) : null}
      </MarketCard>
      {country !== "SG" ? null : data.vacancies ? (
        <MarketCard
          title={t("official.vacancies")}
          description={t("official.vacanciesDetail", { period: period(data.vacancies.period) })}
        >
          <BettyBarList
            label={t("official.vacancies")}
            limit={data.vacancies.industries.length}
            format={(value) => number(value)}
            items={data.vacancies.industries.map((item) => ({
              key: item.name,
              label: sentenceCase(item.name),
              value: item.count,
              accent: false,
            }))}
          />
          <p className="text-xs">{source(data.vacancies.url, t("official.vacanciesSource"))}</p>
        </MarketCard>
      ) : (
        <MarketNote title={t("official.vacanciesMissing")} />
      )}
      <p className="text-xs text-[var(--betty-text-muted)]">{t("official.licence")}</p>
    </>
  );
}
