"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import { buildMaturityRubricNames, type AiFirstStatement } from "@/lib/betty/executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import type { BettyCountryCode } from "@/lib/betty/types";

import { BettyHero, BettyHeroSkeleton, KpiCards, Panel, Segmented } from "./betty-exec-parts";
import { BettyPageSkeleton, BettyState } from "./betty-state";

/** A question with no recorded source reads as unknown, never as external data. */
const SOURCE_KEYS = {
  both: "first.sourceBoth",
  int: "first.sourceInternal",
  ext: "first.sourceExternal",
  unknown: "sourceUnknown",
} as const;

function Question({ item }: { item: AiFirstStatement }) {
  const t = useTranslations("betty.executive.ai");
  return (
    <li className="grid grid-cols-[32px_minmax(0,1fr)] items-start gap-3 px-2 py-4 sm:grid-cols-[34px_minmax(0,1fr)]">
      <span className="grid size-8 place-items-center rounded-full bg-[var(--betty-accent-100)] text-xs font-semibold text-[var(--betty-accent-700)] dark:bg-[var(--betty-accent-900)] dark:text-[var(--betty-accent-300)]">
        {item.num}
      </span>
      <div className="grid min-w-0 gap-2">
        <p className="text-sm font-medium">{item.question}</p>
        <div className="flex flex-wrap gap-1.5">
          <span className="betty-chip">{t(SOURCE_KEYS[item.sources ?? "unknown"])}</span>
          {item.gap ? (
            <span className="betty-chip" data-tone="risk">
              {t("first.dataGap")}
            </span>
          ) : null}
          <span className="betty-chip" data-tone="soft">
            {item.dimensionKey === null ? item.dimension : t(`rubric.${item.dimensionKey}.name`)}
          </span>
        </div>
        {item.confidence === null ? null : (
          <p className="grid max-w-md grid-cols-[auto_minmax(80px,1fr)_auto] items-center gap-3 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
            {t("first.confidence")}
            <span
              aria-hidden="true"
              className="h-1.5 overflow-hidden rounded-full bg-[var(--betty-chart-track)]"
            >
              <span
                className="block h-full rounded-full bg-[var(--betty-accent-500)]"
                style={{ width: `${Math.min(100, Math.max(0, item.confidence))}%` }}
              />
            </span>
            <strong className="font-medium text-[var(--betty-text)] tabular-nums">
              {`${item.confidence}%`}
            </strong>
          </p>
        )}
      </div>
    </li>
  );
}

function useAiFirst(locale: string) {
  const t = useTranslations("betty");
  return useBettyExecutiveAi(
    buildMaturityRubricNames((key) => t(`executive.ai.rubric.${key}.name`)),
    locale,
  );
}

/** The heading of the AI-first view, over the tab strip. */
export function BettyAiFirstHero({ country }: { country: BettyCountryCode }) {
  const t = useTranslations("betty");
  const locale = useLocale();
  const query = useAiFirst(locale);
  if (query.isPending) return <BettyHeroSkeleton />;
  if (query.isError || !query.data?.aiFirst) return null;
  const { statements, scope } = query.data.aiFirst;
  return (
    <BettyHero
      id="betty-ai-first-title"
      title={t("executive.ai.first.title")}
      copy={t("executive.ai.first.summary", { count: statements.length })}
      aside={
        scope !== "" && scope !== country ? (
          <span className="betty-chip" data-tone="info">
            {t("executive.ai.first.scope", { scope })}
          </span>
        ) : undefined
      }
    />
  );
}

/**
 * AI First: executive questions connecting internal evidence with external market
 * intelligence, laid out as betty-next's `executive-ai-first.tsx`. The aggregate holds the
 * question, dimension, confidence number, gap flag and source, but not the confidence band or
 * the written detail, so there is no band filter and no expandable detail.
 */
export function BettyExecutiveAiFirst() {
  const t = useTranslations("betty");
  const locale = useLocale();
  const query = useAiFirst(locale);
  const [filter, setFilter] = useState<"all" | "gap">("all");

  if (query.isPending) return <BettyPageSkeleton label={t("loading")} header={false} />;
  const data = query.data;
  if (query.isError || !data?.aiFirst)
    return (
      <section className="grid min-w-0 gap-4" aria-label={t("executive.ai.first.ariaLabel")}>
        <div className="betty-panel">
          {query.isError ? (
            <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
          ) : (
            <BettyState kind="empty" title={t("executive.ai.first.unavailableTitle")}>
              {t("executive.ai.aggregateUnavailable")}
            </BettyState>
          )}
        </div>
      </section>
    );

  const { statements } = data.aiFirst;
  const gaps = statements.filter((item) => item.gap);
  const shown = filter === "gap" ? gaps : statements;
  const confidences = statements.flatMap((item) =>
    item.confidence === null ? [] : [item.confidence],
  );
  const mean = confidences.length
    ? Math.round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length)
    : null;

  return (
    <section className="grid min-w-0 gap-4" aria-label={t("executive.ai.first.ariaLabel")}>
      {data.isEstimate ? (
        <p>
          <span className="betty-chip">{t("executive.ai.estimateNote")}</span>
        </p>
      ) : null}
      <KpiCards
        cards={[
          {
            label: t("executive.ai.first.priorityQuestions"),
            value: String(statements.length),
          },
          {
            label: t("executive.ai.first.meanConfidence"),
            value: mean === null ? "—" : `${mean}%`,
            detail: t("executive.ai.first.meanConfidenceDetail"),
          },
          {
            label: t("executive.ai.first.dataGaps"),
            value: String(gaps.length),
            status: (
              <span className="betty-chip" data-tone="watch">
                {t("executive.ai.first.review")}
              </span>
            ),
          },
        ]}
      />
      <Panel title={t("executive.ai.first.questions")}>
        <Segmented
          label={t("executive.ai.first.filterQuestions")}
          options={[
            { id: "all", label: t("executive.ai.first.filterAll", { count: statements.length }) },
            { id: "gap", label: t("executive.ai.first.dataGaps") },
          ]}
          value={filter}
          onChange={setFilter}
        />
        {shown.length ? (
          <ol
            className="-mx-2 mt-3 grid min-w-0 divide-y divide-[var(--betty-border)]"
            aria-label={t("executive.ai.first.questions")}
          >
            {shown.map((item) => (
              <Question key={item.num} item={item} />
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
            {t("executive.ai.first.noQuestionsMatch")}
          </p>
        )}
      </Panel>
      {data.refreshedAt === null ? null : (
        <p className="text-xs text-[var(--betty-text-faint)]">
          {t("executive.ai.refreshed", { time: formatBettyTimestamp(locale, data.refreshedAt) })}
        </p>
      )}
    </section>
  );
}
