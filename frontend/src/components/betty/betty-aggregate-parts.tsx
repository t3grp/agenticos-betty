"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import {
  GATED_ISSUE_URL,
  type AggregateCell,
  type AggregateTable,
  type PanelReason,
  type PanelStatus,
} from "@/lib/betty/native-aggregate";

const BADGE_TONE: Record<PanelStatus, string> = {
  ported: "bg-[var(--betty-accent-100)]",
  partial: "bg-[var(--betty-surface)]",
  gap: "bg-[var(--betty-surface)] text-[var(--betty-text-muted)]",
  gated: "bg-[var(--betty-surface)] text-[var(--betty-text-muted)]",
};

export function PanelStatusBadge({ status }: { status: PanelStatus }) {
  const t = useTranslations("betty.aggregate");
  return (
    <span
      className={`rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs ${BADGE_TONE[status]}`}
    >
      {t(`status.${status}`)}
    </span>
  );
}

/**
 * One source panel: its translated title, its status, and the reason when it is not ported in full.
 * `allCountries` marks a panel whose figures cover every country, not the one in the filter.
 * `includesSeaCards` marks a panel whose figures also count the SEA-wide cards.
 */
export function AggregatePanel({
  title,
  status,
  reason,
  allCountries = false,
  includesSeaCards = false,
  children,
}: {
  title: string;
  status: PanelStatus;
  reason: PanelReason | null;
  allCountries?: boolean;
  includesSeaCards?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations("betty.aggregate");
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {title}
          {allCountries ? (
            <span className="ml-2 text-sm font-normal text-[var(--betty-text-muted)]">
              {t("scope.allCountries")}
            </span>
          ) : null}
          {includesSeaCards ? (
            <span className="ml-2 text-sm font-normal text-[var(--betty-text-muted)]">
              {t("scope.includesSeaCards")}
            </span>
          ) : null}
        </h2>
        <PanelStatusBadge status={status} />
      </header>
      {reason === null ? null : (
        <p className="mb-3 text-sm text-[var(--betty-text-muted)]">{t(`reason.${reason}`)}</p>
      )}
      {children}
    </article>
  );
}

/** The link a held view carries to its parity issue. The panel's reason line says why it is held. */
export function GatedNotice() {
  const t = useTranslations("betty.aggregate");
  return (
    <a className="text-sm underline" href={GATED_ISSUE_URL} target="_blank" rel="noreferrer">
      {t("gated.link")}
    </a>
  );
}

/** One cell as text. A withheld count and a missing date each have their own catalog entry. */
export function CellText({ cell }: { cell: AggregateCell }) {
  const t = useTranslations("betty.aggregate");
  if (cell.kind === "value") return <>{cell.text}</>;
  if (cell.kind === "key") return <>{t(`status.${cell.key}`)}</>;
  return <>{t(cell.kind === "withheld" ? "withheld" : "notRecorded")}</>;
}

export function MetricCard({
  title,
  status,
  reason,
  cell,
}: {
  title: string;
  status: PanelStatus;
  reason: PanelReason | null;
  cell: AggregateCell | null;
}) {
  return (
    <AggregatePanel title={title} status={status} reason={reason}>
      {cell === null ? null : (
        <p className="text-2xl font-semibold tabular-nums">{<CellText cell={cell} />}</p>
      )}
    </AggregatePanel>
  );
}

/** A table of source rows. Columns are catalog keys; the first column names each row. */
export function AggregateTableView({ table, caption }: { table: AggregateTable; caption: string }) {
  const t = useTranslations("betty.aggregate");
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th
                key={column}
                scope="col"
                className={`pb-3 font-normal ${index === 0 ? "text-left" : "text-right"}`}
              >
                {t(`columns.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.label} className="border-t border-[var(--betty-border)]">
              <th scope="row" className="py-3 pr-3 text-left font-normal break-words">
                {row.label}
              </th>
              {row.cells.map((cell, index) => (
                <td key={index} className="py-3 pl-4 text-right whitespace-nowrap tabular-nums">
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
