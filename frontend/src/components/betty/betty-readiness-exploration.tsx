"use client";

import { useTranslations } from "next-intl";
import type { ExplorationGroup } from "@/lib/betty/readiness";
import { BettyBarList } from "./betty-charts";
import { oneDecimal } from "./betty-readiness-charts";
import { ReadinessPanel, SectionBand } from "./betty-readiness-parts";
import { BettyState } from "./betty-state";

const MUTED = "text-xs text-[var(--betty-text-muted)]";

/**
 * Workbook charts as ranked bars, one panel per group. betty-next splits skills and learning into
 * two payloads; BettyOS imports one country payload, so there is one run of groups.
 */
export function BettyReadinessExploration({
  groups,
  isError = false,
  onRetry,
}: {
  groups: ExplorationGroup[];
  isError?: boolean;
  onRetry?: () => void;
}) {
  const t = useTranslations("betty.readiness");
  const tSource = useTranslations("betty.sourceCopy.readiness.exploration");
  if (isError) return <BettyState kind="error" title={t("loadError")} onRetry={onRetry} />;
  if (!groups.length) return <BettyState kind="empty" title={t("exploration.empty")} />;
  return (
    <div className="grid min-w-0 gap-4">
      <SectionBand label={t("exploration.band")} />
      {groups.map((group) => (
        <ReadinessPanel
          key={group.id}
          title={group.title || t("exploration.band")}
          description={group.description || t("exploration.description")}
        >
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {group.charts.map((chart) => {
              const title = chart.fallbackTitleIndex
                ? tSource("chartFallback", { count: chart.fallbackTitleIndex })
                : chart.title;
              return (
                <section key={chart.id} className="min-w-0">
                  <h3 className="mb-3 text-[13px] font-semibold">{title}</h3>
                  <p className={`pt-2 pb-4 text-right ${MUTED}`}>{t("exploration.value")}</p>
                  <BettyBarList
                    label={title}
                    limit={10}
                    format={(value) =>
                      chart.percentOnly ? `${value.toFixed(1)}%` : oneDecimal.format(value)
                    }
                    items={chart.rows.map((row) => ({
                      key: String(row.fallbackIndex ?? row.label),
                      label: row.fallbackIndex
                        ? tSource("diagnosticFallback", { count: row.fallbackIndex })
                        : row.label,
                      value: row.value,
                      accent: false,
                    }))}
                  />
                  {chart.description ? (
                    <p className={`mt-3 ${MUTED}`}>{chart.description}</p>
                  ) : null}
                </section>
              );
            })}
          </div>
          {group.badge ? <p className={`mt-4 ${MUTED}`}>{group.badge}</p> : null}
        </ReadinessPanel>
      ))}
    </div>
  );
}
