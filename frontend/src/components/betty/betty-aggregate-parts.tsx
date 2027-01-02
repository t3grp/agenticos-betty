"use client";
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { AggregateCell, AggregateTable } from "@/lib/betty/native-aggregate";

/**
 * One titled panel. `allCountries` marks a panel whose figures cover every country, not the one
 * in the filter.
 */
export function AggregatePanel({
  title,
  allCountries = false,
  wide = false,
  children,
}: {
  title: string;
  allCountries?: boolean;
  /** Takes the full row of a two-column grid, for a table with many columns. */
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("betty.aggregate");
  return (
    <article className={`betty-panel ${wide ? "lg:col-span-2" : ""}`}>
      <header>
        <h2>
          {title}
          {allCountries ? (
            <span className="ml-2 text-[13px] font-normal text-[var(--betty-text-muted)]">
              {t("scope.allCountries")}
            </span>
          ) : null}
        </h2>
      </header>
      {children}
    </article>
  );
}

/** A source date, or a timestamp when it carries a time. Text that is not a date shows as given. */
function DateText({ iso }: { iso: string }) {
  const format = useFormatter();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const date = new Date(dateOnly ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return <>{iso}</>;
  return (
    <time dateTime={iso}>
      {format.dateTime(
        date,
        dateOnly
          ? { dateStyle: "medium", timeZone: "UTC" }
          : { dateStyle: "medium", timeStyle: "short" },
      )}
    </time>
  );
}

/** One cell as text. A withheld count and a missing date each have their own catalog entry. */
export function CellText({ cell }: { cell: AggregateCell }) {
  const t = useTranslations("betty.aggregate");
  if (cell.kind === "value") return <>{cell.text}</>;
  if (cell.kind === "date") return <DateText iso={cell.iso} />;
  if (cell.kind === "key") return <span data-words="">{t(`status.${cell.key}`)}</span>;
  return <span data-words="">{t(cell.kind === "withheld" ? "withheld" : "notRecorded")}</span>;
}

/** A table of source rows. Columns are catalog keys; the first column names each row. */
export function AggregateTableView({ table, caption }: { table: AggregateTable; caption: string }) {
  const t = useTranslations("betty.aggregate");
  return (
    <div className="overflow-x-auto">
      <table className="betty-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th key={column} scope="col" className={index === 0 ? "text-left" : "text-right"}>
                {t(`columns.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="text-left break-words">
                {row.label}
              </th>
              {row.cells.map((cell, index) => (
                <td key={index} className="text-right whitespace-nowrap">
                  <CellText cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
