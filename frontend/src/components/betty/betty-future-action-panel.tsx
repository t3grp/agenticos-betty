"use client";
import { useTranslations } from "next-intl";
import { formatCount, type ActionSlice, type FutureActionPanel } from "@/lib/betty/future-action";
import { marketNumber, type MarketRow } from "@/lib/betty/market";
import { BettyPlannedPanel } from "./betty-planning-parts";
import { BettyPyramid } from "./betty-pyramid";

type Column = { id: string; field?: string; kind: "count" | "days" | "number" | "producer" };

const COLUMNS: Record<Exclude<ActionSlice, "pyramid">, Column[]> = {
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
  const title = t(`panels.${panel.id}.title`);
  const pyramid = panel.slice === "pyramid";
  const notice =
    panel.status === "gated"
      ? t("gatedPanel")
      : panel.status === "producer" || (!available && rows.length === 0)
        ? shared("producerUnavailable")
        : rows.length === 0
          ? t(`panels.${panel.id}.empty`)
          : null;
  const columns = panel.slice && panel.slice !== "pyramid" ? COLUMNS[panel.slice] : [];
  const cell = (row: MarketRow, column: Column) => {
    if (column.kind === "producer") return shared("unavailable");
    const value = formatCount(row, column.field);
    if (value === null) return shared(row.withheld ? "hidden" : "missing");
    return column.kind === "days" ? t("days", { value }) : value;
  };
  if (notice !== null)
    return (
      <BettyPlannedPanel title={shared("notAvailable", { title })}>
        {panel.description && <p>{t(`panels.${panel.id}.description`)}</p>}
        <p>{notice}</p>
      </BettyPlannedPanel>
    );
  return (
    <article className="betty-panel">
      <h2>{title}</h2>
      {panel.description && (
        <p className="betty-panel-description">{t(`panels.${panel.id}.description`)}</p>
      )}
      {pyramid ? (
        <BettyPyramid
          label={title}
          rows={rows.map((row) => ({
            key: row.key,
            label: row.key === "__pooled__" ? shared("pooled") : String(row.values.label),
            value: marketNumber(row, "count", true),
          }))}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="betty-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {t(`columns.${panel.slice}.label`)}
                </th>
                {columns.map((column) => (
                  <th key={column.id} scope="col" className="text-left">
                    {t(`columns.${panel.slice}.${column.id}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="text-left break-words">
                    {row.key === "__pooled__" ? shared("pooled") : String(row.values.label)}
                  </th>
                  {columns.map((column) => (
                    <td key={column.id} className="text-left whitespace-nowrap">
                      {cell(row, column)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {panel.id === "interventions" && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{t("leverNote")}</p>
      )}
    </article>
  );
}
