"use client";

import type { MarketData } from "@/lib/betty/market";
import { marketVerdict } from "@/lib/betty/market-view";
import { OVERVIEW_SLICES } from "@/lib/betty/market-panels";
import { useMarketText } from "./betty-market-parts";

/** The page title: one sentence stating the strongest figure the country has. */
export function MarketVerdict({ data, country }: { data: MarketData; country: string }) {
  const { t, number, rating, country: name, withheld } = useMarketText();
  const verdict = marketVerdict(data);
  const place = name(country);
  switch (verdict.kind) {
    case "grew":
    case "fell":
      return t(`verdict.${verdict.kind}`, { country: place, count: number(verdict.count) });
    case "openJobs":
      return t("verdict.openJobs", { country: place, count: verdict.count });
    case "rating":
      return t("verdict.rating", {
        country: place,
        rating: rating(verdict.rating),
        count: verdict.count,
      });
    case "tension":
      return t("verdict.tension", {
        country: place,
        skill: verdict.label,
        score: number(verdict.score),
      });
    case "none":
      return t(withheld(...OVERVIEW_SLICES) ? "verdict.withheld" : "verdict.none", {
        country: place,
      });
    default:
      return t(`verdict.${verdict.kind}`, { country: place });
  }
}
