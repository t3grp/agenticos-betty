"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useId, useState } from "react";
import { marketNumber, marketWithheld, type MarketRow } from "@/lib/betty/market";
import { titleReviewsHidden, titleWorkLife } from "@/lib/betty/market-view";
import { useMarketText } from "./betty-market-parts";

const COLUMNS = [
  { key: "job_title", label: "segment" },
  { key: "review_count", label: "reviews" },
  { key: "average_overall_rating", label: "overall" },
  { key: "current_review_count", label: "current" },
  { key: "former_review_count", label: "former" },
] as const;
type SortKey = (typeof COLUMNS)[number]["key"];
const BATCH = 10;
const isRating = (key: string) => key.startsWith("average_");

/** Reviews by employee segment, filtered and sorted in place. Withheld figures sort last either way. */
export function MarketReviewTable({ rows }: { rows: readonly MarketRow[] }) {
  const { t, figure, rating } = useMarketText();
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({
    key: "review_count",
    down: true,
  });
  const [limit, setLimit] = useState(BATCH);
  const title = (row: MarketRow) =>
    row.values._pooled === true ? t("pooled") : String(row.values.job_title ?? "");
  const value = (row: MarketRow) =>
    !isRating(sort.key) && titleReviewsHidden(row, sort.key)
      ? null
      : marketNumber(row, sort.key, !isRating(sort.key));
  const matches = rows
    .filter((row) => title(row).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const turn = sort.down ? -1 : 1;
      if (sort.key === "job_title") return turn * title(a).localeCompare(title(b));
      const [left, right] = [value(a), value(b)];
      if (left === null || right === null) return Number(left === null) - Number(right === null);
      return turn * (left - right);
    });
  const shown = matches.slice(0, limit);
  function sortBy(key: SortKey) {
    setLimit(BATCH);
    setSort((current) => ({ key, down: current.key === key ? !current.down : true }));
  }
  const cell = (row: MarketRow, key: string) =>
    isRating(key)
      ? marketWithheld(row, key)
        ? t("hidden")
        : rating(marketNumber(row, key))
      : titleReviewsHidden(row, key)
        ? t("hidden")
        : figure(row, key);
  const workLife = (row: MarketRow) => {
    const { average, hidden } = titleWorkLife(row);
    return hidden ? t("hidden") : average === null ? t("notMeasured") : rating(average);
  };
  const Icon = sort.down ? ArrowDown : ArrowUp;
  return (
    <div className="grid min-w-0 gap-3">
      <label htmlFor={filterId} className="sr-only">
        {t("segments.filterLabel")}
      </label>
      <input
        id={filterId}
        type="search"
        value={query}
        placeholder={t("segments.filter")}
        onChange={(event) => {
          setQuery(event.target.value);
          setLimit(BATCH);
        }}
        className="h-9 w-full max-w-70 rounded-[10px] border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-3 text-sm pointer-coarse:h-11"
      />
      <div
        role="group"
        aria-label={t("segments.sortLabel")}
        className="flex flex-wrap items-center gap-2"
      >
        <span aria-hidden="true" className="text-xs font-semibold text-[var(--betty-text-muted)]">
          {t("segments.sort")}
        </span>
        {COLUMNS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={sort.key === key}
            onClick={() => sortBy(key)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-2.5 text-[13px] font-medium pointer-coarse:h-11"
          >
            {t(`segments.${label}`)}
            {sort.key === key ? (
              <Icon aria-hidden="true" size={14} />
            ) : (
              <ArrowUpDown aria-hidden="true" size={14} />
            )}
          </button>
        ))}
      </div>
      {shown.length > 0 ? (
        <div className="min-w-0 overflow-x-auto">
          <table className="betty-table min-w-120" aria-label={t("segments.table")}>
            <thead>
              <tr>
                {COLUMNS.map(({ key, label }) => (
                  <th
                    key={key}
                    scope="col"
                    data-numeric={key !== "job_title" || undefined}
                    className="text-left"
                    aria-sort={
                      sort.key === key ? (sort.down ? "descending" : "ascending") : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => sortBy(key)}
                      className="inline-flex items-center gap-1"
                    >
                      {t(`segments.${label}`)}
                      {sort.key === key ? <Icon aria-hidden="true" size={14} /> : null}
                    </button>
                  </th>
                ))}
                <th scope="col" data-numeric>
                  {t("segments.workLife")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="text-left">
                    {title(row)}
                  </th>
                  {COLUMNS.slice(1).map(({ key }) => (
                    <td key={key} data-numeric className="whitespace-nowrap">
                      {cell(row, key)}
                    </td>
                  ))}
                  <td data-numeric className="whitespace-nowrap">
                    {workLife(row)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status" className="text-sm text-[var(--betty-text-muted)]">
          {t("segments.none")}
        </p>
      )}
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--betty-text-muted)]">
        <span>{t("segments.showing", { shown: shown.length, total: matches.length })}</span>
        {shown.length < matches.length ? (
          <button
            type="button"
            className="betty-header-control"
            onClick={() => setLimit(limit + BATCH)}
          >
            {t("segments.more")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
