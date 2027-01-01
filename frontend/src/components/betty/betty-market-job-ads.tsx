"use client";

import type { MarketData } from "@/lib/betty/market";
import type { JobAdGroup, JobAds, JobAdsReport } from "@/lib/tables-api";
import {
  MarketCard,
  MarketEvidence,
  MarketNote,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";

const TOP_ROLES = 10;
const SITES: Record<JobAdsReport["sites"][number]["site"], { name: string; currency: string }> = {
  mycareersfuture: { name: "MyCareersFuture", currency: "S$" },
  jobthai: { name: "JobThai", currency: "฿" },
  jobtopgun: { name: "JobTopGun", currency: "฿" },
};

/** Weekly counts of the job ads open on each job site, apart from the dashboard snapshot. */
export function MarketJobAds({ report }: { report: MarketData["jobAds"] }) {
  const { t } = useMarketText();
  if (!report) return null;
  if (report === "unavailable")
    return <MarketNote title={t("jobAds.title")}>{t("jobAds.unavailable")}</MarketNote>;
  return (
    <>
      {report.sites.map(({ site, ads }) =>
        ads ? null : (
          <MarketNote key={site} title={t("jobAds.title")}>
            {t("jobAds.empty", { site: SITES[site].name })}
          </MarketNote>
        ),
      )}
      {report.sites.some(({ ads }) => ads) && (
        <>
          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
            {report.sites.map(
              ({ site, ads }) => ads && <SiteCards key={site} ads={ads} {...SITES[site]} />,
            )}
          </div>
          <p className="text-xs text-[var(--betty-text-muted)]">{t("jobAds.note")}</p>
        </>
      )}
    </>
  );
}

function SiteCards({ ads, name, currency }: { ads: JobAds; name: string; currency: string }) {
  const { t, number, locale } = useMarketText();
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "Asia/Singapore",
  }).format(new Date(ads.collected_at));
  const roles = [...ads.roles].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const all = t("jobAds.all", { count: roles.length });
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
            : t("jobAds.range", {
                from: `${currency}${number(group.pay_from)}`,
                to: `${currency}${number(group.pay_to)}`,
              }),
        ],
      }))}
    />
  );
  return (
    <>
      <MarketCard
        title={t("jobAds.roles", { site: name })}
        description={t("jobAds.rolesDetail", { total: number(ads.open_ads), date })}
      >
        {table("role", t("jobAds.roles", { site: name }), roles.slice(0, TOP_ROLES))}
        <MarketEvidence summary={all}>{table("role", `${name}: ${all}`, roles)}</MarketEvidence>
      </MarketCard>
      {ads.levels.length > 0 && (
        <MarketCard
          title={t("jobAds.levels", { site: name })}
          description={t("jobAds.levelsDetail")}
        >
          {table("level", t("jobAds.levels", { site: name }), ads.levels)}
        </MarketCard>
      )}
    </>
  );
}
