"use client";

import { useEffect, useState } from "react";
import { marketNumber, marketWithheld, type MarketData } from "@/lib/betty/market";
import { isHiddenCount } from "@/lib/betty/market-view";
import { MarketCard, MarketNote, MarketTable, useMarketText } from "./betty-market-parts";

function MonthlyResults({ report }: { report: MarketData["jobSources"] }) {
  const { t, number, locale } = useMarketText();
  const expiry = typeof report === "object" ? Date.parse(report.expires_at ?? "") : NaN;
  const [expired, setExpired] = useState<number | null>(() =>
    expiry <= Date.now() ? expiry : null,
  );
  useEffect(() => {
    const remaining = expiry - Date.now();
    if (!Number.isFinite(remaining)) return;
    const timer = window.setTimeout(() => setExpired(expiry), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [expiry]);
  if (!report) return null;
  if (typeof report === "string" || report.state !== "ready") {
    const state = typeof report === "string" ? report : report.state;
    return <MarketNote title={t("websites.live")}>{t(`websites.${state}`)}</MarketNote>;
  }
  const exported = Date.parse(report.exported_at ?? "");
  if (!Number.isFinite(exported) || expiry - exported !== 86_400_000 || expired === expiry)
    return <MarketNote title={t("websites.live")}>{t("websites.stale")}</MarketNote>;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <MarketCard
      title={t("websites.live")}
      description={t("websites.detail", { date: date.format(exported) })}
    >
      <MarketTable
        label={t("websites.live")}
        wrapFirst
        headers={[t("websites.source"), t("websites.month"), t("metrics.postings")]}
        rows={report.websites.map(({ site, month: period, count }) => ({
          key: site,
          cells: [
            site,
            period ? month.format(new Date(period + "-01T00:00:00Z")) : t("unavailable"),
            !period
              ? t("websites.unreported")
              : count !== null && Number.isSafeInteger(count) && count >= 5
                ? number(count)
                : t("hidden"),
          ],
        }))}
      />
    </MarketCard>
  );
}

export function MarketSources({ data }: { data: MarketData }) {
  const { t, number, locale } = useMarketText();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const rows = (data.slices.sourceConfidence ?? []).map((row) => {
    const hidden = row.withheld || isHiddenCount(row, "posting_count");
    const count = hidden ? null : marketNumber(row, "posting_count", true);
    const posted = Date.parse(String(row.values.last_posted ?? ""));
    const label = String(row.values.source_name ?? "").trim();
    return {
      key: row.key,
      cells: [
        row.values._pooled === true
          ? t("pooled")
          : hidden
            ? t("hidden")
            : label || t("notSpecified"),
        count && Number.isFinite(posted) && !marketWithheld(row, "last_posted")
          ? date.format(posted)
          : t("unavailable"),
        hidden ? t("hidden") : number(count),
      ],
    };
  });
  return (
    <>
      <MonthlyResults
        key={typeof data.jobSources === "object" ? data.jobSources.expires_at : data.jobSources}
        report={data.jobSources}
      />
      {rows.length ? (
        <MarketCard
          title={t("websites.title")}
          description={t("websites.note")}
          tag={t("snapshotTag")}
        >
          <MarketTable
            label={t("websites.title")}
            wrapFirst
            headers={[t("websites.source"), t("websites.latest"), t("metrics.postings")]}
            rows={rows}
          />
        </MarketCard>
      ) : (
        <MarketNote title={t("websites.missing")} />
      )}
    </>
  );
}
