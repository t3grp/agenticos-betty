"use client";

import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import type { AiMaturityDimension, MaturityPosture } from "@/lib/betty/executive-ai";
import type { BettyCountryCode } from "@/lib/betty/types";

const card =
  "grid content-start gap-1 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4";

/**
 * The source trend label (`sg-ai-insights.tsx`): up improves, down declines, flat is steady.
 * A dimension with no recorded trend reads as unknown, never as steady.
 */
function trendLabel(trend: AiMaturityDimension["trend"], unknown: string): string {
  if (trend === "up") return "↑ Improving";
  if (trend === "down") return "↓ Declining";
  if (trend === "flat") return "→ Steady";
  return unknown;
}

function PostureCards({ posture }: { posture: MaturityPosture }) {
  // i18n-exempt: source posture card labels from executive-ai-maturity.tsx; values are data.
  const cards = [
    {
      label: "Overall posture",
      value: `Level ${posture.overall}`,
      detail: posture.detail,
    },
    ...(posture.strengths.length
      ? [
          {
            label: "Strengths",
            value: `${posture.strengths.length} at L${posture.strengths[0]?.level}`,
            detail: posture.strengths.map((row) => row.name).join(" · "),
          },
        ]
      : []),
    ...(posture.watch.length
      ? [
          {
            label: "Watch",
            value: `${posture.watch.length} at L${posture.watch[0]?.level}`,
            detail: posture.watch.map((row) => row.name).join(" · "),
          },
        ]
      : []),
  ];
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {cards.map((item) => (
        <div key={item.label} className={card}>
          <dt className="text-xs text-[var(--betty-text-muted)]">{item.label}</dt>
          <dd className="text-2xl font-semibold text-[var(--betty-text)] tabular-nums">
            {item.value}
          </dd>
          <dd className="text-xs text-[var(--betty-text-muted)]">{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * AI Maturity: talent and culture, from the AI reference aggregate.
 * Source: `executive-ai-maturity.tsx` + `sg-ai-insights.tsx`. Only Singapore has
 * maturity data; other countries get the source's not-available panel. The radar
 * and bar charts of SgAiInsights are not ported (no BettyOS chart primitive for
 * them); their rows render as lists. Per-dimension notes, SG insights and tags
 * are not in the aggregate and stay pending.
 */
export function BettyExecutiveMaturity({ country }: { country: BettyCountryCode }) {
  const t = useTranslations("betty");
  const locale = useLocale();
  const query = useBettyExecutiveAi();

  if (country !== "SG") {
    // i18n-exempt: source not-available copy; the catalog key is listed in betty-docs/port-notes-a.md.
    return (
      <section aria-label="AI maturity" className="grid gap-3">
        {/* i18n-exempt: source not-available copy from executive-ai-maturity.tsx; the country name is data. */}
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          {t(`countries.${country}`)} data: Not available
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t(`countries.${country}`)} AI tool adoption, learning completions, and fluency data: Not
          available for this scope yet.
        </p>
      </section>
    );
  }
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
  const maturity = data?.maturity ?? null;
  const insights = data?.insights ?? null;
  if (data === null || maturity === null) {
    // i18n-exempt: pending-state copy; the catalog key is listed in betty-docs/port-notes-a.md.
    return (
      <section aria-label="AI maturity" className="grid gap-3">
        {/* i18n-exempt: pending-state copy; the aggregate name is data, the catalog key is listed in betty-docs/port-notes-a.md. */}
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          AI maturity data: Not available
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          The AI reference aggregate is not imported yet.
        </p>
      </section>
    );
  }

  return (
    // i18n-exempt: source tab label from executive-ai-maturity.tsx.
    <section aria-label="AI maturity" className="grid gap-6">
      <header className="grid gap-1">
        {/* i18n-exempt: source hero copy from executive-ai-maturity.tsx. */}
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]">
          AI maturity: talent and culture
        </h2>
        {/* i18n-exempt: source hero copy from executive-ai-maturity.tsx. */}
        <p className="text-sm text-[var(--betty-text-muted)]">
          Current placement in Singapore across 9 dimensions and 5 market-grounded maturity levels.
        </p>
        {data.isEstimate ? (
          <p>
            <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-text-muted)]">
              {t("executive.ai.estimateNote")}
            </span>
          </p>
        ) : null}
      </header>

      <PostureCards posture={maturity.posture} />

      <article className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
        {/* i18n-exempt: source table headings from sg-ai-insights.tsx. */}
        <h3 className="text-base font-semibold text-[var(--betty-text)]">Dimensions</h3>
        {/* i18n-exempt: source table headings from sg-ai-insights.tsx. */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[var(--betty-text-muted)]">
                <th scope="col" className="pb-3 font-normal">
                  Dimension
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  Level
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  Trend
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  Confidence
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  Priority gap
                </th>
              </tr>
            </thead>
            <tbody>
              {maturity.dimensions.map((row) => (
                <tr key={row.key} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 pr-3 text-left font-normal">
                    <span className="block font-medium text-[var(--betty-text)]">{row.name}</span>
                    <span className="block text-xs text-[var(--betty-text-muted)]">{row.sub}</span>
                  </th>
                  <td className="py-3 pl-4 text-right whitespace-nowrap tabular-nums">
                    L{row.level} · {row.levelTag}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {trendLabel(row.trend, t("executive.ai.trendUnknown"))}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {row.confidence ?? "—"}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {row.priorityGap ? "Priority gap" : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      {insights === null ? null : (
        <>
          {insights.columns.map((column) => (
            <article
              key={column.key}
              className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
            >
              <h3 className="text-base font-semibold text-[var(--betty-text)]">{column.title}</h3>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {column.metrics.map((metric) => (
                  <div key={metric.label} className="grid gap-1">
                    <dt className="text-xs text-[var(--betty-text-muted)]">{metric.label}</dt>
                    <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
                      {metric.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <h4 className="text-sm font-semibold text-[var(--betty-text)]">{column.listTitle}</h4>
              <ul className="grid list-disc gap-1 pl-4 text-sm text-[var(--betty-text-muted)]">
                {column.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <ul className="grid gap-2">
                {column.bars.map((bar) => (
                  <li key={bar.label} className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-[var(--betty-text)]">{bar.label}</span>
                    <span className="text-[var(--betty-text-muted)]">
                      {bar.text} · {bar.value ?? t("executive.ai.valueUnavailable")}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}

          {insights.working.length + insights.fixing.length === 0 ? null : (
            <div className="grid gap-6 xl:grid-cols-2">
              {(
                [
                  ["What's working", insights.working], // i18n-exempt: source section title from sg-ai-insights.tsx.
                  ["What needs fixing", insights.fixing], // i18n-exempt: source section title from sg-ai-insights.tsx.
                ] as const
              ).map(([title, items]) =>
                items.length ? (
                  <article
                    key={title}
                    className="grid content-start gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
                  >
                    {/* i18n-exempt: source section titles from sg-ai-insights.tsx. */}
                    <h3 className="text-base font-semibold text-[var(--betty-text)]">{title}</h3>
                    <ul className="grid list-disc gap-1 pl-4 text-sm text-[var(--betty-text-muted)]">
                      {items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </article>
                ) : null,
              )}
            </div>
          )}

          {insights.dumbbell.length === 0 &&
          insights.literacy.length === 0 &&
          insights.fluency.length === 0 ? null : (
            <article className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
              {/* i18n-exempt: source section title from sg-ai-insights.tsx. */}
              <h3 className="text-base font-semibold text-[var(--betty-text)]">
                Adoption steps and programmes
              </h3>
              {/* i18n-exempt: source programme labels from sg-ai-insights.tsx; row labels are data. */}
              <ul className="grid gap-2">
                {insights.dumbbell.map((step) => (
                  <li key={step.name} className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-[var(--betty-text)]">
                      {step.name} — {step.label}
                    </span>
                    <span className="text-[var(--betty-text-muted)]">
                      {step.pct === null ? t("executive.ai.valueUnavailable") : `${step.pct}%`}
                      {step.note ? ` · ${step.note}` : ""}
                    </span>
                  </li>
                ))}
                {insights.literacy.map((row) => (
                  <li
                    key={`literacy-${row.label}`}
                    className="flex flex-wrap justify-between gap-2 text-sm"
                  >
                    <span className="text-[var(--betty-text)]">Literacy: {row.label}</span>
                    <span className="text-[var(--betty-text-muted)] tabular-nums">
                      {row.value ?? t("executive.ai.valueUnavailable")}
                    </span>
                  </li>
                ))}
                {insights.fluency.map((row) => (
                  <li
                    key={`fluency-${row.label}`}
                    className="flex flex-wrap justify-between gap-2 text-sm"
                  >
                    <span className="text-[var(--betty-text)]">Fluency: {row.label}</span>
                    <span className="text-[var(--betty-text-muted)] tabular-nums">
                      {row.value ?? t("executive.ai.valueUnavailable")}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          )}
        </>
      )}

      {data.refreshedAt === null ? null : (
        <p className="text-xs text-[var(--betty-text-faint)]">
          {/* i18n-exempt: provenance label; the date is data. */}
          Refreshed {formatBettyTimestamp(locale, data.refreshedAt)} SGT.
        </p>
      )}
    </section>
  );
}
