"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ReadinessData, ReadinessRow } from "@/lib/betty/readiness";
import {
  readableLabel,
  readinessFigure,
  readinessHidden,
  scopeMatrix,
} from "@/lib/betty/readiness-view";
import { oneDecimal } from "./betty-readiness-charts";
import { ReadinessPanel, ReadinessSelect } from "./betty-readiness-parts";

type Metric = "readiness_score" | "evidence_confidence_score";
const TIERS = [
  "var(--betty-chart-track)",
  "var(--betty-accent-200)",
  "var(--betty-accent-400)",
  "var(--betty-accent-500)",
  "var(--betty-accent-600)",
  "var(--betty-accent-700)",
];
const MUTED = "text-[var(--betty-text-muted)]";

/** Capability by readiness scope, one metric at a time; a cell opens its evidence. */
export function ReadinessScopeMatrix({ data, wide }: { data: ReadinessData; wide: boolean }) {
  const t = useTranslations("betty.readiness");
  const [metric, setMetric] = useState<Metric>("readiness_score");
  const [selected, setSelected] = useState<{ capability: string; scope: string } | null>(null);
  const matrix = scopeMatrix(data);
  const figure = (row: ReadinessRow | undefined, field: string) =>
    row ? readinessFigure(row, field) : null;
  const values = matrix.rows.flatMap(({ key }) =>
    matrix.columns.map((scope) => figure(matrix.cell(key, scope), metric) ?? 0),
  );
  const top = Math.max(1, ...values);
  const chosen = matrix.rows.find((row) => row.key === selected?.capability);
  const chosenRow = selected ? matrix.cell(selected.capability, selected.scope) : undefined;
  const confidence = figure(chosenRow, "evidence_confidence_score");
  const age = figure(chosenRow, "evidence_freshness_days");
  const metricLabel = t(`matrix.scores.${metric}`);
  return (
    <ReadinessPanel
      title={t("panels.scopeMatrix")}
      description={t("matrix.description")}
      wide={wide}
      action={
        <ReadinessSelect<Metric>
          label={t("matrix.metric")}
          value={metric}
          onChange={(next) => {
            setMetric(next);
            setSelected(null);
          }}
          options={[
            { id: "readiness_score", label: t("matrix.readiness") },
            { id: "evidence_confidence_score", label: t("matrix.confidence") },
          ]}
        />
      }
    >
      <div className="grid gap-4">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs">
            <caption className="sr-only">{`${t("panels.scopeMatrix")}: ${metricLabel}`}</caption>
            <thead>
              <tr>
                <th scope="col" className="sr-only">
                  {t("capability")}
                </th>
                {matrix.columns.map((scope) => (
                  <th key={scope} scope="col" className={cn("px-1 font-medium", MUTED)}>
                    {readableLabel(scope)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map(({ key, label }) => (
                <tr key={key}>
                  <th scope="row" className={cn("px-1 text-left font-medium", MUTED)}>
                    <span className="block max-w-28 truncate sm:max-w-48" title={label}>
                      {label}
                    </span>
                  </th>
                  {matrix.columns.map((scope) => {
                    const row = matrix.cell(key, scope);
                    const value = figure(row, metric);
                    const hidden = row !== undefined && readinessHidden(row, metric);
                    const tier = value === null ? 0 : Math.min(5, Math.ceil((value / top) * 5));
                    return (
                      <td key={scope} className="min-w-8 p-0 text-center">
                        {value === null ? (
                          <span
                            className={cn(
                              "block rounded-[4px] border border-dashed border-[var(--betty-border)] p-1",
                              MUTED,
                            )}
                          >
                            {hidden ? t("hidden") : t("missing")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            aria-label={`${label}, ${readableLabel(scope)}: ${oneDecimal.format(value)}`}
                            aria-pressed={selected?.capability === key && selected.scope === scope}
                            onClick={() => setSelected({ capability: key, scope })}
                            className="w-full rounded-[4px] p-1 tabular-nums aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-[var(--betty-focus)] pointer-coarse:min-h-11"
                            style={{
                              background: TIERS[tier],
                              color:
                                tier >= 3
                                  ? "#ffffff"
                                  : tier
                                    ? "var(--betty-accent-950)"
                                    : undefined,
                            }}
                          >
                            {oneDecimal.format(value)}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className={cn("mt-2 flex flex-wrap items-center gap-1.5 text-xs", MUTED)}>
            {t("less")}
            {TIERS.map((background) => (
              <span
                key={background}
                aria-hidden="true"
                className="size-3 rounded-[4px]"
                style={{ background }}
              />
            ))}
            {t("more")}
            <span className="ml-2">{t("matrix.unknown")}</span>
          </div>
        </div>
        {chosen && selected ? (
          <dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-[var(--betty-border-strong)] bg-[var(--betty-page)] p-4 text-sm sm:grid-cols-3">
            {[
              [t("matrix.pair"), `${chosen.label} · ${readableLabel(selected.scope)}`],
              [metricLabel, oneDecimal.format(figure(chosenRow, metric) ?? 0)],
              [
                t("matrix.evidence"),
                confidence === null
                  ? t("unavailable")
                  : t("matrix.evidenceValue", {
                      confidence: oneDecimal.format(confidence),
                      days: age === null ? t("unavailable") : oneDecimal.format(age),
                    }),
              ],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className={cn("text-xs", MUTED)}>{term}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className={cn("text-xs", MUTED)}>{t("matrix.hint")}</p>
        )}
      </div>
    </ReadinessPanel>
  );
}
