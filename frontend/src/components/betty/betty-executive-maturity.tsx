"use client";

import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import {
  buildMaturityRubricNames,
  type AiMaturityDimension,
  type MaturityPosture,
} from "@/lib/betty/executive-ai";
import type { BettyCountryCode } from "@/lib/betty/types";

const card =
  "grid content-start gap-1 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4";

/**
 * The source trend label (`sg-ai-insights.tsx`): up improves, down declines, flat is steady.
 * A dimension with no recorded trend reads as unknown, never as steady.
 */
function trendLabel(
  trend: AiMaturityDimension["trend"],
  labels: { up: string; down: string; flat: string; unknown: string },
): string {
  if (trend === "up") return labels.up;
  if (trend === "down") return labels.down;
  if (trend === "flat") return labels.flat;
  return labels.unknown;
}

function PostureCards({ posture }: { posture: MaturityPosture }) {
  const t = useTranslations("betty");
  const overallTag = t(`executive.ai.levels.${posture.overallTag}`);
  const detail =
    posture.top === posture.bottom
      ? overallTag
      : t(
          posture.uneven
            ? "executive.ai.maturity.unevenRange"
            : "executive.ai.maturity.range",
          { levelTag: overallTag, bottom: posture.bottom, top: posture.top },
        );
  const cards = [
    {
      label: t("executive.ai.maturity.overallPosture"),
      value: t("executive.ai.maturity.level", { level: posture.overall }),
      detail,
    },
    ...(posture.strengths.length
      ? [
          {
            label: t("executive.ai.maturity.strengths"),
            value: t("executive.ai.maturity.atLevel", {
              count: posture.strengths.length,
              level: posture.strengths[0]?.level ?? posture.overall,
            }),
            detail: posture.strengths
              .map((row) => t(`executive.ai.rubric.${row.key}.name`))
              .join(" · "),
          },
        ]
      : []),
    ...(posture.watch.length
      ? [
          {
            label: t("executive.ai.maturity.watch"),
            value: t("executive.ai.maturity.atLevel", {
              count: posture.watch.length,
              level: posture.watch[0]?.level ?? posture.overall,
            }),
            detail: posture.watch
              .map((row) => t(`executive.ai.rubric.${row.key}.name`))
              .join(" · "),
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
  const rubricNames = buildMaturityRubricNames((key) => t(`executive.ai.rubric.${key}.name`));
  const query = useBettyExecutiveAi(rubricNames);

  if (country !== "SG") {
    const countryName = t(`countries.${country}`);
    return (
      <section aria-label={t("executive.ai.maturity.ariaLabel")} className="grid gap-3">
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          {t("executive.ai.maturity.countryUnavailableTitle", { country: countryName })}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("executive.ai.maturity.countryUnavailableBody", { country: countryName })}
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
    return (
      <section aria-label={t("executive.ai.maturity.ariaLabel")} className="grid gap-3">
        <h2 className="text-base font-semibold text-[var(--betty-text)]">
          {t("executive.ai.maturity.unavailableTitle")}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("executive.ai.aggregateUnavailable")}
        </p>
      </section>
    );
  }

  return (
    <section aria-label={t("executive.ai.maturity.ariaLabel")} className="grid gap-6">
      <header className="grid gap-1">
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]">
          {t("executive.ai.maturity.title")}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("executive.ai.maturity.summary")}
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
        <h3 className="text-base font-semibold text-[var(--betty-text)]">
          {t("executive.ai.maturity.dimensions")}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[var(--betty-text-muted)]">
                <th scope="col" className="pb-3 font-normal">
                  {t("executive.ai.maturity.dimension")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("executive.ai.maturity.levelHeading")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("executive.ai.maturity.trend")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("executive.ai.maturity.confidence")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("executive.ai.maturity.priorityGap")}
                </th>
              </tr>
            </thead>
            <tbody>
              {maturity.dimensions.map((row) => (
                <tr key={row.key} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 pr-3 text-left font-normal">
                    <span className="block font-medium text-[var(--betty-text)]">
                      {t(`executive.ai.rubric.${row.key}.name`)}
                    </span>
                    <span className="block text-xs text-[var(--betty-text-muted)]">
                      {t(`executive.ai.rubric.${row.key}.sub`)}
                    </span>
                  </th>
                  <td className="py-3 pl-4 text-right whitespace-nowrap tabular-nums">
                    L{row.level} · {t(`executive.ai.levels.${row.levelTag}`)}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {trendLabel(row.trend, {
                      up: t("executive.ai.trends.up"),
                      down: t("executive.ai.trends.down"),
                      flat: t("executive.ai.trends.flat"),
                      unknown: t("executive.ai.trendUnknown"),
                    })}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {row.confidence ?? "—"}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {row.priorityGap ? t("executive.ai.maturity.priorityGap") : "—"}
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
                  ["working", insights.working],
                  ["fixing", insights.fixing],
                ] as const
              ).map(([title, items]) =>
                items.length ? (
                  <article
                    key={title}
                    className="grid content-start gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
                  >
                    <h3 className="text-base font-semibold text-[var(--betty-text)]">
                      {t(`executive.ai.maturity.${title}`)}
                    </h3>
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
              <h3 className="text-base font-semibold text-[var(--betty-text)]">
                {t("executive.ai.maturity.programmes")}
              </h3>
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
                    <span className="text-[var(--betty-text)]">
                      {t("executive.ai.maturity.literacy", { label: row.label })}
                    </span>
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
                    <span className="text-[var(--betty-text)]">
                      {t("executive.ai.maturity.fluency", { label: row.label })}
                    </span>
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
          {t("executive.ai.refreshed", {
            time: formatBettyTimestamp(locale, data.refreshedAt),
          })}
        </p>
      )}
    </section>
  );
}
