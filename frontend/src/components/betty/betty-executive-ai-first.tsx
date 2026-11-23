"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import type { BettyCountryCode } from "@/lib/betty/types";

/**
 * The source label for a question's evidence source (`executive-ai-first.tsx`).
 * A question with no recorded source reads as unknown, never as external data.
 */
function sourceLabel(source: "int" | "ext" | "both" | null, unknown: string): string {
  if (source === "both") return "Internal + external data"; // i18n-exempt: source evidence-source label from executive-ai-first.tsx.
  if (source === "int") return "Internal data"; // i18n-exempt: source evidence-source label from executive-ai-first.tsx.
  if (source === "ext") return "External data"; // i18n-exempt: source evidence-source label from executive-ai-first.tsx.
  return unknown;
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
  const query = useBettyExecutiveAi();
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
    // i18n-exempt: pending-state copy; the catalog key is listed in betty-docs/port-notes-a.md.
    return (
      <section aria-label="AI First" className="grid gap-3">
        {/* i18n-exempt: pending-state copy; the aggregate name is data, the catalog key is listed in betty-docs/port-notes-a.md. */}
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          AI-first questions: Not available
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          The AI reference aggregate is not imported yet.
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
    // i18n-exempt: source tab label from executive-ai-first.tsx.
    <section aria-label="AI First" className="grid gap-6">
      <header className="grid gap-1">
        {/* i18n-exempt: source hero copy from executive-ai-first.tsx; the count is data. */}
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]">
          AI-first workforce questions
        </h2>
        {/* i18n-exempt: source hero copy from executive-ai-first.tsx; the count is data. */}
        <p className="text-sm text-[var(--betty-text-muted)]">
          {statements.length} executive questions connect internal evidence with external market
          intelligence and make remaining data gaps explicit.
        </p>
        {aiFirst.scope !== "" && aiFirst.scope !== country ? (
          <p>
            <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-accent-500)]">
              {/* i18n-exempt: source scope chip from executive-ai-first.tsx; the scope code is data. */}
              Regional ({aiFirst.scope})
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

      {/* i18n-exempt: source stat labels and details from executive-ai-first.tsx; values are data. */}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Priority questions", value: String(statements.length), detail: null },
          {
            label: "Data gaps",
            value: String(gaps.length),
            detail: "Questions with a Betty AI data gap.",
          },
          {
            label: "Mean confidence",
            value: meanConfidence === null ? "—" : `${meanConfidence}%`,
            detail: "Mean of the published confidence values.",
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
        {/* i18n-exempt: source panel title from executive-ai-first.tsx. */}
        <h3 className="text-base font-semibold text-[var(--betty-text)]">Questions</h3>
        {/* i18n-exempt: source filter labels from executive-ai-first.tsx; the count is data. */}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter questions">
          {(
            [
              ["all", `All ${statements.length}`],
              ["gap", "Data gaps"],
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
                    {/* i18n-exempt: confidence value label; the number is data. */}
                    Confidence {item.confidence}%
                  </span>
                )}
                <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
                  {sourceLabel(item.sources, t("executive.ai.sourceUnknown"))}
                </span>
                {item.gap ? (
                  <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-accent-500)]">
                    {/* i18n-exempt: source chip label from executive-ai-first.tsx. */}
                    Betty AI data gap
                  </span>
                ) : null}
                <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
                  {item.dimension}
                </span>
              </p>
            </li>
          ))}
        </ol>
        {shown.length === 0 ? (
          <p className="text-sm text-[var(--betty-text-muted)]">
            {/* i18n-exempt: empty-filter copy; the catalog key is listed in betty-docs/port-notes-a.md. */}
            No questions match this filter.
          </p>
        ) : null}
      </article>

      {data.refreshedAt === null ? null : (
        <p className="text-xs text-[var(--betty-text-faint)]">
          {/* i18n-exempt: provenance label; the date is data. */}
          Refreshed {formatBettyTimestamp(locale, data.refreshedAt)} SGT.
        </p>
      )}
    </section>
  );
}
