"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId } from "react";
import { isHiddenCount, type RankedRow, type Score } from "@/lib/betty/market-view";
import { marketNumber, marketWithheld, type MarketRow } from "@/lib/betty/market";
import { isReleasedBettySlice } from "@/lib/betty/people-disclosure";
import { isNotStated, regionName, sectorKey, sentenceCase } from "@/lib/betty/market-labels";
import { BettyBarList, isWords } from "./betty-charts";
import { marketMetricText } from "./betty-market-panel";

export type MarketUnit = "count" | "percent" | "score" | "signed";

/** Every way the market screens turn a stored value into words, in the reader's language. */
export function useMarketText() {
  const t = useTranslations("betty.market");
  const policy = useTranslations("betty.state")("withheld");
  const locale = useLocale();
  const number = (value: number | null, unit: MarketUnit = "count") =>
    value === null ? t("unavailable") : marketMetricText(value, unit);
  return {
    t,
    locale,
    number,
    /** The policy line when every slice behind a panel is withheld; null when one may be read. */
    withheld: (...slices: string[]) =>
      slices.every((slice) => !isReleasedBettySlice("agg_market_native", slice)) ? policy : null,
    rating: (value: number | null) =>
      value === null ? t("unavailable") : t("rating", { value: marketMetricText(value, "score") }),
    country: (code: string) => regionName(locale, code),
    sector: (value: string) => {
      const key = sectorKey(value);
      return key ? t(`sectors.${key}`) : sentenceCase(value);
    },
    category: (value: string) => (isNotStated(value) ? t("notSpecified") : sentenceCase(value)),
    /** One figure from a row: the value, the withheld note, or a missing-value note. */
    figure: (row: MarketRow | undefined, field: string, unit: MarketUnit = "count") => {
      if (!row) return t("unavailable");
      const count = unit === "count";
      if (count ? isHiddenCount(row, field) : marketWithheld(row, field)) return t("hidden");
      return number(marketNumber(row, field, count), unit);
    },
    score: ({ average, count, hidden }: Score) =>
      hidden || count === null
        ? t(hidden ? "hidden" : "unavailable")
        : t("scoreWithCount", {
            score:
              average === null
                ? t("notMeasured")
                : t("rating", { value: marketMetricText(average, "score") }),
            count: marketMetricText(count, "count"),
          }),
  };
}

export function MarketCard({
  title,
  description,
  tag,
  tone,
  wide,
  children,
}: {
  title: string;
  description?: ReactNode;
  tag?: string;
  tone?: "info";
  /** Take the whole row of a two-column grid. */
  wide?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`betty-panel ${wide ? "lg:col-span-2" : ""}`}>
      <header>
        <div className="min-w-0 flex-[1_1_12rem]">
          <h2 id={id}>{title}</h2>
          {description ? <p className="betty-panel-description">{description}</p> : null}
        </div>
        {tag ? (
          <span className="betty-chip" data-tone={tone ?? "soft"}>
            {tag}
          </span>
        ) : null}
      </header>
      <div className="grid min-w-0 gap-3">{children}</div>
    </section>
  );
}

/** The same card on one line, for a panel whose figures are not there. */
export function MarketNote({
  title,
  children,
  wide,
}: {
  title: string;
  children?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      role="status"
      className={`flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-4 py-2 text-[13px] leading-[18px] shadow-[var(--betty-shadow-card)] ${wide ? "lg:col-span-2" : ""}`}
    >
      <span className="font-semibold">{title}</span>
      {children ? <span className="min-w-0 text-[var(--betty-text-muted)]">{children}</span> : null}
    </div>
  );
}

export type RankedProps = {
  /** Accessible name, and the visible heading when `heading` is set. */
  label: string;
  heading?: boolean;
  metricLabel?: string;
  rows: readonly RankedRow[];
  name: (item: RankedRow) => string;
  unit?: MarketUnit;
  max?: number;
  limit?: number;
  reference?: { value: number; label: string };
};

/** A ranked list with its leader in purple. A withheld figure says so instead of drawing a bar. */
export function MarketRanked({
  label,
  heading,
  metricLabel,
  rows,
  name,
  unit = "count",
  max,
  limit = 10,
  reference,
}: RankedProps) {
  const { t } = useMarketText();
  const named = rows.filter((item) => !item.remainder && item.value !== null);
  const highest = Math.max(...named.map((item) => item.value!));
  // Level leaders would each need the accent, so it marks a single row or none.
  const leaders = named.filter((item) => item.value === highest);
  const leader = named.length > 1 && leaders.length === 1 ? leaders[0] : undefined;
  return (
    <BettyBarList
      label={label}
      title={heading ? label : undefined}
      metricLabel={metricLabel}
      max={max}
      limit={limit}
      reference={reference}
      format={(value) => marketMetricText(value, unit)}
      items={rows.map((item) => ({
        key: item.row.key,
        label: item.pooled ? t("pooled") : name(item),
        value: item.value ?? 0,
        text: item.value === null ? t("hidden") : undefined,
        accent: item === leader,
        neutral: item.remainder,
      }))}
    />
  );
}

/** A plain figure, with its sign, currency or percent mark. */
const NUMBER = /^[+\-−–<]?\s?[^\d\s]{0,3}\d[\d,.]*%?$/;

export function MarketTable({
  label,
  headers,
  rows,
  numeric: named,
  wrapFirst,
  wrapLast,
}: {
  label: string;
  headers: readonly string[];
  rows: readonly { key: string; cells: readonly ReactNode[] }[];
  /** Indexes of the figure columns, for a table whose cells are not all plain text. */
  numeric?: readonly number[];
  /** Columns stay on one line and the table scrolls, unless one of these lets it wrap. */
  wrapFirst?: boolean;
  wrapLast?: boolean;
}) {
  // A column of figures lines up on the right, so its digits compare down the page.
  const numeric = headers.map((_, index) =>
    named
      ? named.includes(index)
      : index > 0 &&
        rows.some(({ cells }) => NUMBER.test(String(cells[index]))) &&
        rows.every(({ cells }) => NUMBER.test(String(cells[index])) || isWords(cells[index])),
  );
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="betty-table" aria-label={label}>
        <thead>
          <tr>
            {headers.map((header, index) => (
              <th
                key={header}
                scope="col"
                className={numeric[index] ? undefined : "text-left"}
                data-numeric={numeric[index] || undefined}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key}>
              {cells.map((cell, index) =>
                index === 0 ? (
                  <th
                    key={headers[index]}
                    scope="row"
                    className={wrapFirst ? "text-left" : "text-left whitespace-nowrap"}
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    key={headers[index]}
                    data-numeric={numeric[index] || undefined}
                    className={
                      wrapLast && index === cells.length - 1 ? "min-w-48" : "whitespace-nowrap"
                    }
                  >
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The rows behind a chart, closed until asked for. */
export function MarketEvidence({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="betty-evidence min-w-0">
      <summary data-plain="">
        {summary}
        <ChevronDown aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}
