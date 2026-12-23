"use client";

import type { MarketData } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import {
  rankRows,
  reviewScore,
  reviewSegment,
  SCORE_FIELDS,
  type RankedRow,
} from "@/lib/betty/market-view";
import { BettyDonut, BettyMetrics } from "./betty-charts";
import {
  MarketCard,
  MarketNote,
  MarketRanked,
  MarketTable,
  useMarketText,
} from "./betty-market-parts";

type Props = { data: MarketData; country: string };
/** A rating reads as good from 3 of 5 and as mixed from 2 of 5. */
const GOOD = 3;
const MIXED = 2;

export function MarketQuality({ data, country }: Props) {
  const evidence = data.slices.notionSentimentSourceCoverage ?? [];
  return (
    <>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Confidence data={data} country={country} />
        <Leadership data={data} country={country} />
        <Sentiment data={data} country={country} />
        <Takeaways data={data} country={country} />
        {evidence.length > 0 ? <EvidenceCoverage data={data} /> : null}
      </div>
      <Digest data={data} />
    </>
  );
}

function Confidence({ data, country }: Props) {
  const { t, number, country: name } = useMarketText();
  const row = data.slices.signalConfidence?.[0];
  if (!row)
    return (
      <MarketNote title={t("confidence.empty")}>
        {t("confidence.emptyDetail", { country: name(country) })}
      </MarketNote>
    );
  const sources = new Set(
    (data.slices.sourceConfidence ?? []).map((item) => String(item.values.source_name)),
  ).size;
  return (
    <MarketCard title={t("confidence.title")} description={t("confidence.description")}>
      <BettyMetrics
        items={[
          {
            key: "score",
            label: t("confidence.blended"),
            value: number(marketNumber(row, "confidence_score"), "percent"),
            detail: t("confidence.sources", { count: sources }),
          },
        ]}
      />
    </MarketCard>
  );
}

function Leadership({ data, country }: Props) {
  const { t, rating, country: name, withheld } = useMarketText();
  const { average } = reviewScore(
    reviewSegment(data.slices.glassdoorCountries, country, "all"),
    "senior_leadership",
  );
  if (average === null)
    return (
      <MarketNote title={t("leadership.empty")}>
        {withheld("glassdoorCountries") ?? t("leadership.emptyDetail", { country: name(country) })}
      </MarketNote>
    );
  const shown = Math.round(average * 10) / 10;
  const verdict = shown >= GOOD ? "good" : shown >= MIXED ? "mixed" : "poor";
  const tone = { good: "good", mixed: "watch", poor: "risk" }[verdict];
  return (
    <MarketCard title={t("leadership.title")} description={t("leadership.description")}>
      <BettyMetrics
        items={[
          {
            key: "rating",
            label: t("leadership.rating"),
            value: rating(average),
            status: (
              <span className="betty-chip" data-tone={tone}>
                {t(`leadership.${verdict}`)}
              </span>
            ),
          },
        ]}
      />
    </MarketCard>
  );
}

/** A rating out of five and survey shares are different measures: side by side, never blended. */
function Sentiment({ data, country }: Props) {
  const { t, rating, country: name, withheld } = useMarketText();
  const { average, count } = reviewScore(
    reviewSegment(data.slices.glassdoorCountries, country, "all"),
    "overall",
  );
  const survey = rankRows(data.slices.sentiment ?? [], "metric_label", {
    field: "metric_value",
    kind: "rate",
  });
  if (average === null && survey.length === 0)
    return (
      <MarketNote title={t("talentSentiment.empty")}>
        {withheld("glassdoorCountries", "sentiment") ??
          t("talentSentiment.emptyDetail", { country: name(country) })}
      </MarketNote>
    );
  const answer = (item: RankedRow) =>
    item.row.values.sentiment_topic === "reason_to_move"
      ? t("talentSentiment.reason", { reason: item.label })
      : item.label;
  return (
    <MarketCard
      title={t("talentSentiment.title")}
      description={t("talentSentiment.description", { country: name(country) })}
    >
      {average !== null && count !== null ? (
        <BettyMetrics
          items={[
            {
              key: "rating",
              label: t("talentSentiment.rating"),
              value: rating(average),
              detail: t("talentSentiment.reviews", { count }),
            },
          ]}
        />
      ) : null}
      {survey.length > 0 ? (
        <MarketRanked
          label={t("talentSentiment.survey")}
          heading
          metricLabel={t("metrics.respondents")}
          rows={survey}
          name={answer}
          unit="percent"
          max={100}
          limit={survey.length}
        />
      ) : null}
    </MarketCard>
  );
}

function Takeaways({ data, country }: Props) {
  const { t, rating, country: name, withheld } = useMarketText();
  const row = reviewSegment(data.slices.glassdoorCountries, country, "all");
  const ranked = SCORE_FIELDS.filter((field) => field !== "overall")
    .flatMap((field) => {
      const { average } = reviewScore(row, field);
      return average === null ? [] : [{ field, score: Math.round(average * 10) / 10 }];
    })
    .sort((a, b) => b.score - a.score);
  return (
    <MarketCard title={t("takeaways.title")} description={t("takeaways.description")}>
      {ranked.length > 0 ? (
        <ul className="grid gap-3">
          {ranked.map(({ field, score }, index) => {
            const tone = score >= GOOD ? "positive" : "negative";
            return (
              <li key={field} className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-0.5">
                  <p className="text-sm font-medium">
                    {field === "senior_leadership"
                      ? t("takeaways.management")
                      : t(`scores.${field}`)}
                  </p>
                  <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                    {t(
                      index > 0 && index === ranked.length - 1
                        ? "takeaways.lowest"
                        : "takeaways.place",
                      { rating: rating(score), place: index + 1, count: ranked.length },
                    )}
                  </p>
                </div>
                <span className="betty-chip" data-tone={tone === "positive" ? "good" : "risk"}>
                  {t(`takeaways.${tone}`)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status" className="text-sm text-[var(--betty-text-muted)]">
          {withheld("glassdoorCountries") ?? t("takeaways.empty", { country: name(country) })}
        </p>
      )}
    </MarketCard>
  );
}

function EvidenceCoverage({ data }: { data: MarketData }) {
  const { t, number } = useMarketText();
  const rows = rankRows(data.slices.notionSentimentSourceCoverage ?? [], "platform", {
    field: "records",
  });
  const total = rows.reduce((sum, item) => sum + (item.value ?? 0), 0);
  const complete = rows.every((item) => item.value !== null);
  return (
    <MarketCard
      title={t("evidenceCoverage.title")}
      description={t("evidenceCoverage.description")}
      wide
    >
      {complete ? (
        <BettyDonut
          label={t("evidenceCoverage.title")}
          items={rows.flatMap((item) =>
            item.value
              ? [
                  {
                    key: item.row.key,
                    label: item.pooled ? t("pooled") : item.label,
                    value: item.value,
                  },
                ]
              : [],
          )}
          format={(value) => number(value)}
          centre={{ value: number(total), caption: t("evidenceCoverage.total") }}
        />
      ) : (
        <>
          <MarketRanked
            label={t("evidenceCoverage.title")}
            rows={rows}
            name={(item) => item.label}
          />
          <p className="text-xs text-[var(--betty-text-muted)]">{t("evidenceCoverage.partial")}</p>
        </>
      )}
    </MarketCard>
  );
}

function Digest({ data }: { data: MarketData }) {
  const { t, category, sector, figure } = useMarketText();
  const rows = data.slices.intelligenceDigest ?? [];
  const confidence = data.slices.signalConfidence?.[0]?.values.confidence_score;
  return (
    <MarketCard title={t("digest.title")} description={t("digest.description")}>
      {rows.length > 0 ? (
        <MarketTable
          label={t("digest.title")}
          wrapLast
          headers={[
            t("roleFamily"),
            t("sector"),
            t("metrics.postings"),
            t("digest.share"),
            t("digest.action"),
          ]}
          rows={rows.map((row) => {
            const pooled = row.values._pooled === true;
            const action = String(row.values.suggested_action);
            return {
              key: row.key,
              cells: [
                pooled
                  ? t("pooled")
                  : row.values._no_sector
                    ? t("digest.allRoles")
                    : category(String(row.values.role_family ?? "")),
                pooled
                  ? t("pooled")
                  : row.values._no_sector
                    ? t("digest.noSector")
                    : sector(String(row.values.priority_sector ?? "")),
                figure(row, "posting_count"),
                figure(row, "market_momentum_score", "percent"),
                <>
                  {t(`actions.${action}`)}
                  {action === "unavailable" ? null : (
                    <span className="block text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                      {t(`actionBasis.${action}`, {
                        count: marketNumber(row, "posting_count", true) ?? 0,
                        confidence: Number(confidence ?? 0),
                      })}
                    </span>
                  )}
                </>,
              ],
            };
          })}
        />
      ) : (
        <p role="status" className="text-sm text-[var(--betty-text-muted)]">
          {t("digest.empty")}
        </p>
      )}
    </MarketCard>
  );
}
