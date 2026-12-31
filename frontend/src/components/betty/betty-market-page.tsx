"use client";

import {
  Briefcase,
  ChartNoAxesCombined,
  GalleryVerticalEnd,
  GitCompareArrows,
  Landmark,
  MessageSquareText,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { MarketData } from "@/lib/betty/market";
import { hasWebsiteResults, marketNumber } from "@/lib/betty/market";
import { MARKET_TABS, OVERVIEW_SLICES } from "@/lib/betty/market-panels";
import { hasCountryEvidence } from "@/lib/betty/market-view";
import { OFFICIAL_SOURCES } from "@/lib/betty/official-statistics";
import { MarketEmpty } from "./betty-market-empty";
import { MarketGallery } from "./betty-market-gallery";
import { MarketOfficial } from "./betty-market-official";
import { MarketOverview } from "./betty-market-overview";
import { useMarketText } from "./betty-market-parts";
import { MarketPostings } from "./betty-market-postings";
import { MarketQuality } from "./betty-market-quality";
import { MarketReviews } from "./betty-market-reviews";
import { MarketSignals } from "./betty-market-signals";
import { MarketVerdict } from "./betty-market-verdict";
import { BettyTabs } from "./betty-tabs";

type Tab = (typeof MARKET_TABS)[number];
const TABS: Record<
  Tab,
  { icon: LucideIcon; Panel: (props: { data: MarketData; country: string }) => React.ReactNode }
> = {
  overview: { icon: ChartNoAxesCombined, Panel: MarketOverview },
  reviews: { icon: MessageSquareText, Panel: MarketReviews },
  market: { icon: GitCompareArrows, Panel: MarketSignals },
  postings: { icon: Briefcase, Panel: MarketPostings },
  official: { icon: Landmark, Panel: MarketOfficial },
  quality: { icon: ShieldCheck, Panel: MarketQuality },
  "data-gallery": { icon: GalleryVerticalEnd, Panel: MarketGallery },
};

/** Market Signals. Betty-next serves this page at /market, /pipeline and /clients. */
export function MarketPage({
  data,
  country,
  tab,
  onTab,
  tour,
}: {
  data: MarketData;
  country: string;
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** Anchor for the product tour. */
  tour?: string;
}) {
  const { t, number, locale, country: name, withheld } = useMarketText();
  if (!hasCountryEvidence(data) && !hasWebsiteResults(data))
    return (
      <div data-tour={tour} className="grid min-w-0 gap-4">
        <MarketEmpty title={t("noData", { country: name(country) })}>
          {t(withheld(...OVERVIEW_SLICES) ? "noDataWithheld" : "noDataDetail", {
            country: name(country),
          })}
        </MarketEmpty>
        {Object.hasOwn(OFFICIAL_SOURCES, country) ? <MarketOfficial country={country} /> : null}
      </div>
    );
  const reviews = data.slices.glassdoorSegments?.find((row) => row.values.segment === "all");
  const count = reviews ? marketNumber(reviews, "review_count", true) : null;
  const { Panel } = TABS[tab];
  return (
    <article className="grid min-w-0 gap-4">
      <header data-tour={tour}>
        <h1 className="max-w-3xl text-2xl font-semibold">
          <MarketVerdict data={data} country={country} />
        </h1>
      </header>
      <BettyTabs
        label={t("tabsLabel")}
        value={tab}
        onChange={onTab}
        tabs={MARKET_TABS.map((id) => ({
          id,
          label: t(`tabs.${id}`),
          icon: TABS[id].icon,
          count: id === "reviews" && count !== null ? number(count) : undefined,
        }))}
      />
      <div role="tabpanel" aria-label={t(`tabs.${tab}`)} className="grid min-w-0 gap-4">
        <Panel data={data} country={country} />
      </div>
      {data.snapshot && !Number.isNaN(Date.parse(data.snapshot)) ? (
        <p className="text-xs text-[var(--betty-text-muted)]">
          {t("snapshot", {
            date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
              new Date(data.snapshot),
            ),
          })}
        </p>
      ) : null}
    </article>
  );
}
