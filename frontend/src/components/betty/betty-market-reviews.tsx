"use client";

import type { MarketData } from "@/lib/betty/market";
import { MarketEmpty } from "./betty-market-empty";
import { useMarketText } from "./betty-market-parts";
import {
  MarketRatingTrend,
  MarketReviewPulse,
  MarketSubScores,
  MarketTenureGap,
} from "./betty-market-review-panels";

export function MarketReviews({ data, country }: { data: MarketData; country: string }) {
  const { t, country: name, withheld } = useMarketText();
  const policy = withheld("glassdoorCountries", "glassdoorEmployeeViews");
  if (!data.slices.glassdoorCountries?.length && !data.slices.glassdoorEmployeeViews?.length)
    return policy ? (
      <MarketEmpty title={policy} />
    ) : (
      <MarketEmpty title={t("pulse.empty")}>
        {t("pulse.emptyDetail", { country: name(country) })}
      </MarketEmpty>
    );
  return (
    <>
      <MarketReviewPulse data={data} country={country} totals />
      <MarketSubScores data={data} />
      <MarketRatingTrend data={data} />
      <MarketTenureGap data={data} country={country} />
    </>
  );
}
