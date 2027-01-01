"use client";

import type { MarketData } from "@/lib/betty/market";
import type { JobAdGroup } from "@/lib/tables-api";
import {
  MarketCard,
  MarketEvidence,
  MarketNote,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";

const TOP_ROLES = 10;

/** Weekly counts of the job ads open in Singapore, apart from the dashboard snapshot. */
export function MarketJobAds({ report }: { report: MarketData["jobAds"] }) {
  const { t, number, locale } = useMarketText();
  if (!report) return null;
  if (report === "unavailable")
    return <MarketNote title={t("jobAds.title")}>{t("jobAds.unavailable")}</MarketNote>;
  if (report.state === "off") return null;
  if (!report.ads) return <MarketNote title={t("jobAds.title")}>{t("jobAds.empty")}</MarketNote>;

  const { ads } = report;
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "Asia/Singapore",
  }).format(new Date(ads.collected_at));
  const roles = [...ads.roles].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const table = (kind: "role" | "level", label: string, groups: readonly JobAdGroup[]) => (
    <MarketTable
      label={label}
      wrapFirst
      headers={[t(`jobAds.${kind}`), t("jobAds.count"), t("jobAds.pay")]}
      rows={groups.map((group) => ({
        key: group.name,
        cells: [
          group.name,
          group.count === null ? t("hidden") : number(group.count),
          group.pay_from === null || group.pay_to === null
            ? t("unavailable")
            : t("jobAds.range", { from: number(group.pay_from), to: number(group.pay_to) }),
        ],
      }))}
    />
  );
  return (
    <>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <MarketCard
          title={t("jobAds.roles")}
          description={t("jobAds.rolesDetail", { total: number(ads.open_ads), date })}
        >
          {table("role", t("jobAds.roles"), roles.slice(0, TOP_ROLES))}
          <MarketEvidence summary={t("jobAds.all", { count: roles.length })}>
            {table("role", t("jobAds.all", { count: roles.length }), roles)}
          </MarketEvidence>
        </MarketCard>
        <MarketCard title={t("jobAds.levels")} description={t("jobAds.levelsDetail")}>
          {table("level", t("jobAds.levels"), ads.levels)}
        </MarketCard>
      </div>
      <p className="text-xs text-[var(--betty-text-muted)]">{t("jobAds.note")}</p>
    </>
  );
}
