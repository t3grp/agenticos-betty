"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import { buildMaturityRubricNames } from "@/lib/betty/executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import type { BettyCountryCode } from "@/lib/betty/types";

/**
 * The source label for a question's evidence source (`executive-ai-first.tsx`).
 * A question with no recorded source reads as unknown, never as external data.
 */
function sourceLabel(
  source: "int" | "ext" | "both" | null,
  labels: { both: string; internal: string; external: string; unknown: string },
): string {
  if (source === "both") return labels.both;
  if (source === "int") return labels.internal;
  if (source === "ext") return labels.external;
  return labels.unknown;
}

type Filter = "all" | "gap";

/**
 * AI First: executive questions connecting internal evidence with external market
 * intelligence. Source: `executive-ai-first.tsx`. The aggregate projects the
 * question, dimension, confidence number, gap flag and source — but not the
 * confidence band, the why-it-matters detail, the internal/external source lists,
 * the triangulation or the good-answer lists — so the list renders without the
 * source's expandable detail, and the confidence filters are pending. Counts are
 * computed from the projected rows only.
 */
export function BettyExecutiveAiFirst({ country }: { country: BettyCountryCode }) {
  const t = useTranslations("betty");
  const locale = useLocale();
  const rubricNames = buildMaturityRubricNames((key) => t(`executive.ai.rubric.${key}.name`));
  const query = useBettyExecutiveAi(rubricNames, locale);
  const [filter, setFilter] = useState<Filter>("all");

  if (query.isPending) {
    return (
      <p role="status" className="text-sm text-[var(--betty-text-muted)]">
        {t("loading")}
      </p>
    );
  }
  if (query.isError) {
    return (
      <p role="alert" className="text-sm text-[var(--betty-text-muted)]">
        {t("loadError")}
      </p>
    );
  }
  const data = query.data;
  const aiFirst = data?.aiFirst ?? null;
  if (data === null || aiFirst === null) {
    return (
      <section aria-label={t("executive.ai.first.ariaLabel")} className="grid gap-3">
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          {t("executive.ai.first.unavailableTitle")}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("executive.ai.aggregateUnavailable")}
        </p>
      </section>
    );
  }

  const statements = aiFirst.statements;
  const gaps = statements.filter((item) => item.gap);
  const shown = filter === "gap" ? gaps : statements;
  const confidences = statements
    .map((item) => item.confidence)
    .filter((value): value is number => value !== null);
  const meanConfidence =
    confidences.length > 0
      ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length)
      : null;

  return (
    <section aria-label={t("executive.ai.first.ariaLabel")} className="grid gap-6">
      <header className="grid gap-1">
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]">
          {t("executive.ai.first.title")}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("executive.ai.first.summary", { count: statements.length })}
        </p>
        {aiFirst.scope !== "" && aiFirst.scope !== country ? (
          <p>
            <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-accent-500)]">
              {t("executive.ai.first.scope", { scope: aiFirst.scope })}
            </span>
          </p>
        ) : null}
        {data.isEstimate ? (
          <p>
            <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-text-muted)]">
              {t("executive.ai.estimateNote")}
            </span>
          </p>
        ) : null}
      </header>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: t("executive.ai.first.priorityQuestions"),
            value: String(statements.length),
            detail: null,
          },
          {
            label: t("executive.ai.first.dataGaps"),
            value: String(gaps.length),
            detail: t("executive.ai.first.dataGapsDetail"),
          },
          {
            label: t("executive.ai.first.meanConfidence"),
            value: meanConfidence === null ? "—" : `${meanConfidence}%`,
            detail: t("executive.ai.first.meanConfidenceDetail"),
          },
        ].map((item) => (
          <div
            key={item.label}
            className="grid content-start gap-1 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
          >
            <dt className="text-xs text-[var(--betty-text-muted)]">{item.label}</dt>
            <dd className="text-2xl font-semibold text-[var(--betty-text)] tabular-nums">
              {item.value}
            </dd>
            {item.detail === null ? null : (
              <dd className="text-xs text-[var(--betty-text-muted)]">{item.detail}</dd>
            )}
          </div>
        ))}
      </dl>

      <article className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
        <h3 className="text-base font-semibold text-[var(--betty-text)]">
          {t("executive.ai.first.questions")}
        </h3>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t("executive.ai.first.filterQuestions")}
        >
          {(
            [
              ["all", t("executive.ai.first.filterAll", { count: statements.length })],
              ["gap", t("executive.ai.first.dataGaps")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={
                filter === value
                  ? "rounded-full bg-[var(--betty-accent-500)] px-3 py-1 text-xs font-medium text-white"
                  : "rounded-full border border-[var(--betty-border)] px-3 py-1 text-xs font-medium text-[var(--betty-text)]"
              }
            >
              {label}
            </button>
          ))}
        </div>

        <ol className="grid divide-y divide-[var(--betty-border)]">
          {shown.map((item) => (
            <li key={item.num} className="grid gap-2 py-4">
              <p className="flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--betty-accent-100)] text-xs font-semibold text-[var(--betty-accent-500)]">
                  {item.num}
                </span>
                <span className="text-sm leading-relaxed font-medium text-[var(--betty-text)]">
                  {item.question}
                </span>
              </p>
              <p className="flex flex-wrap gap-1.5 pl-11">
                {item.confidence === null ? null : (
                  <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
                    {t("executive.ai.first.confidence", { value: item.confidence })}
                  </span>
                )}
                <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
                  {sourceLabel(item.sources, {
                    both: t("executive.ai.first.sourceBoth"),
                    internal: t("executive.ai.first.sourceInternal"),
                    external: t("executive.ai.first.sourceExternal"),
                    unknown: t("executive.ai.sourceUnknown"),
                  })}
                </span>
                {item.gap ? (
                  <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-accent-500)]">
                    {t("executive.ai.first.dataGap")}
                  </span>
                ) : null}
                <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
                  {item.dimensionKey === null
                    ? item.dimension
                    : t(`executive.ai.rubric.${item.dimensionKey}.name`)}
                </span>
              </p>
            </li>
          ))}
        </ol>
        {shown.length === 0 ? (
          <p className="text-sm text-[var(--betty-text-muted)]">
            {t("executive.ai.first.noQuestionsMatch")}
          </p>
        ) : null}
      </article>

      {data.refreshedAt === null ? null : (
        <p className="text-xs text-[var(--betty-text-faint)]">
          {t("executive.ai.refreshed", {
            time: formatBettyTimestamp(locale, data.refreshedAt),
          })}
        </p>
      )}
    </section>
  );
}
