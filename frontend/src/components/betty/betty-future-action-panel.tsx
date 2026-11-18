"use client";
import { useTranslations } from "next-intl";
import { formatCount, type ActionSlice, type FutureActionPanel } from "@/lib/betty/future-action";
import type { MarketRow } from "@/lib/betty/market";

type Column = { id: string; field?: string; kind: "count" | "days" | "number" | "producer" };

const COLUMNS: Record<ActionSlice, Column[]> = {
  watchlist: [
    { id: "priority", kind: "count" },
    { id: "aging", field: "aging", kind: "days" },
  ],
  interventions: [
    { id: "joiners", kind: "producer" },
    { id: "promotions", kind: "producer" },
    { id: "learners", kind: "count" },
    { id: "hours", field: "hours", kind: "number" },
  ],
  pyramid: [{ id: "people", kind: "count" }],
};

export function BettyFutureActionPanel({
  panel,
  rows,
  available,
}: {
  panel: FutureActionPanel;
  rows: MarketRow[];
  available: boolean;
}) {
  const t = useTranslations("betty.futureAction");
  const shared = useTranslations("betty.planning");
  const notice =
    panel.status === "gated"
      ? t("gatedPanel")
      : panel.status === "producer" || !available
        ? shared("producerUnavailable")
        : rows.length === 0
          ? t(`panels.${panel.id}.empty`)
          : null;
  const columns = COLUMNS[panel.slice!];
  const cell = (row: MarketRow, column: Column) => {
    if (column.kind === "producer") return shared("unavailable");
    const value = formatCount(row, column.field);
    if (value === null) return shared(row.withheld ? "hidden" : "missing");
    return column.kind === "days" ? t("days", { value }) : value;
  };
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
      <h2 className="font-semibold">{t(`panels.${panel.id}.title`)}</h2>
      {panel.description && (
        <p className="mt-1 text-sm text-[var(--betty-text-muted)]">
          {t(`panels.${panel.id}.description`)}
        </p>
      )}
      {notice !== null ? (
        <p className="mt-4 text-sm text-[var(--betty-text-muted)]">{notice}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t(`panels.${panel.id}.title`)}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left">
                  {t(`columns.${panel.slice}.label`)}
                </th>
                {columns.map((column) => (
                  <th key={column.id} scope="col" className="pb-3 pl-4 text-right">
                    {t(`columns.${panel.slice}.${column.id}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 pr-3 text-left font-normal break-words">
                    {row.key === "__pooled__" ? shared("pooled") : String(row.values.label)}
                  </th>
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className="py-3 pl-4 text-right whitespace-nowrap tabular-nums"
                    >
                      {cell(row, column)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {panel.id === "interventions" && notice === null && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{t("leverNote")}</p>
      )}
    </article>
  );
}
