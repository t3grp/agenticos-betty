"use client";
import { useTranslations } from "next-intl";
import { marketDepth, type MarketData } from "@/lib/betty/market";

/**
 * Market depth vs the source M4 module: which depth items the imported
 * aggregates cover, and which are pending because their source endpoint has
 * no Tables producer (sentiment word cloud, market-outlook run, raw-tables
 * read). Pending is a state, never an estimate.
 */
export function BettyMarketDepth({ data }: { data: MarketData }) {
  const t = useTranslations("betty.market");
  return (
    <section
      aria-label={t("depth.title")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("depth.title")}</h2>
      <ul className="space-y-2 text-sm">
        {marketDepth(data).map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>{t(`depth.${item.id}`)}</span>
            <span className="text-[var(--betty-text-muted)]">{t(`depth.${item.status}`)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("depth.note")}</p>
    </section>
  );
}
