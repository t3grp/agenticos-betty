"use client";

import { useTranslations } from "next-intl";
import {
  READINESS_RULE_ACTIONS,
  isWithheldCount,
  isWithheldOperandRow,
  type ExplorationGroup,
  type ReadinessPillars,
  type ReadinessRuleAction,
} from "@/lib/betty/readiness";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const isWithheldRow = (capability: { demand: number | null; mappedSupply: number | null }) =>
  isWithheldOperandRow(capability.demand, capability.mappedSupply);

// The action names come from the rule-action list rather than being written out here: a label
// is catalog copy in `betty.readiness.ruleActions`, and the data value only keys the lookup.
const [TRAIN, HIRE, BORROW_RENT, AT_RISK, ON_TRACK, NOT_ASSESSED] = READINESS_RULE_ACTIONS;
const ACTION_STYLE: Record<ReadinessRuleAction, { labelKey: string; tone: string }> = {
  [TRAIN]: { labelKey: "train", tone: "bg-[var(--betty-series-1)] text-white" },
  [HIRE]: { labelKey: "hire", tone: "bg-[var(--betty-series-2)] text-white" },
  [BORROW_RENT]: { labelKey: "borrowRent", tone: "bg-[var(--betty-series-3)] text-white" },
  [AT_RISK]: { labelKey: "atRisk", tone: "bg-red-600 text-white" },
  [ON_TRACK]: { labelKey: "onTrack", tone: "bg-[var(--betty-border)]" },
  [NOT_ASSESSED]: { labelKey: "notAssessed", tone: "bg-[var(--betty-border)]" },
};

/**
 * Readiness pillars with the draft Train / Hire / Borrow-Rent / At risk call
 * per capability (source: ReadinessPillarsPanel). Every call shows which rule
 * fired and why; the panel is draft until Bridget reviews it in the source,
 * and here until the pillar tables are imported and reviewed.
 * Per-skill drill-down is pending: it needs person_skills/skills rows, which
 * the importer drops — see betty-docs/port-notes-b.md.
 * `pillars === null` means the pillar tables are not imported yet (fail soft);
 * `isError` means the read failed for another reason, and the panel says so
 * instead of reading as "not imported yet".
 */
export function BettyReadinessPillars({
  pillars,
  isError = false,
}: {
  pillars: ReadinessPillars | null;
  isError?: boolean;
}) {
  const t = useTranslations("betty.readiness");
  const tAction = useTranslations("betty.readiness.ruleActions");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  if (isError) {
    return (
      <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 xl:col-span-2">
        <h2 className="font-semibold">{t("pillars.title")}</h2>
        <p role="alert" className="mt-2 text-sm text-[var(--betty-text-muted)]">
          {t("loadError")}
        </p>
      </article>
    );
  }
  if (!pillars) {
    return (
      <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 xl:col-span-2">
        <h2 className="font-semibold">{t("pillars.title")}</h2>
        <p className="mt-2 text-sm text-[var(--betty-text-muted)]">{t("pillars.pending")}</p>
      </article>
    );
  }
  // Fail closed: chips count only fully visible rows, so the withheld rows' actions cannot be
  // recovered by differencing the chips against the visible rows. The total of withheld rows is
  // shown as a plain count, without which action they carry.
  const allRows = pillars.pillars.flatMap((pillar) => pillar.capabilities);
  const withheldRows = allRows.filter(isWithheldRow).length;
  const shownCounts = Object.fromEntries(
    (Object.keys(pillars.actionCounts) as ReadinessRuleAction[]).map((action) => [
      action,
      allRows.filter((row) => !isWithheldRow(row) && row.action === action).length,
    ]),
  ) as Record<ReadinessRuleAction, number>;
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 xl:col-span-2">
      <h2 className="font-semibold">{t("pillars.title")}</h2>
      {pillars.draft && (
        <p className="mt-2 text-sm text-[var(--betty-text-muted)]">{t("pillars.draft")}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {(Object.keys(pillars.actionCounts) as ReadinessRuleAction[]).map((action) => (
          <span
            key={action}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${ACTION_STYLE[action].tone}`}
          >
            {tAction(ACTION_STYLE[action].labelKey)}: {counts.format(shownCounts[action])}
          </span>
        ))}
      </div>
      {withheldRows > 0 && (
        <p className="mt-2 text-xs text-[var(--betty-text-muted)]">
          {t("pillars.withheldRows", { count: withheldRows })}
        </p>
      )}
      {pillars.pillars.map((pillar) => (
        <section key={pillar.key} className="mt-6">
          <h3 className="font-semibold">
            {pillar.displayCopy === "unassigned"
              ? tSourceCopy("readiness.unassigned")
              : pillar.label}
            {pillar.averageReadiness !== null && (
              <span className="ml-2 font-normal text-[var(--betty-text-muted)]">
                {t("pillars.average", {
                  average: pillar.averageReadiness,
                  measured: pillar.measuredCount,
                })}
              </span>
            )}
          </h3>
          {(pillar.displayCopy === "unassigned" || pillar.description) && (
            <p className="mt-1 text-sm text-[var(--betty-text-muted)]">
              {pillar.displayCopy === "unassigned"
                ? tSourceCopy("readiness.unassignedDescription")
                : pillar.description}
            </p>
          )}
          {pillar.capabilities.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {pillar.displayCopy === "unassigned"
                    ? tSourceCopy("readiness.unassigned")
                    : pillar.label}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className="pb-3 text-left">
                      {t("pillars.capability")}
                    </th>
                    <th scope="col" className="pb-3 text-right">
                      {t("pillars.readiness")}
                    </th>
                    <th scope="col" className="pb-3 text-right">
                      {t("pillars.target")}
                    </th>
                    <th scope="col" className="pb-3 text-right">
                      {t("pillars.demand")}
                    </th>
                    <th scope="col" className="pb-3 text-right">
                      {t("pillars.supply")}
                    </th>
                    <th scope="col" className="pb-3 text-right">
                      {t("pillars.action")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pillar.capabilities.map((capability) => (
                    <tr
                      key={capability.capabilityKey}
                      className="border-t border-[var(--betty-border)]"
                    >
                      <th scope="row" className="py-3 pr-4 text-left font-normal">
                        {capability.capability}
                        {capability.overrideApplied && (
                          <span className="ml-2 text-xs text-[var(--betty-text-muted)]">
                            {t("pillars.overrideApplied")}
                          </span>
                        )}
                        {capability.reason && (
                          <span className="mt-1 block text-xs text-[var(--betty-text-muted)]">
                            {capability.reason}
                          </span>
                        )}
                      </th>
                      <td className="py-3 text-right tabular-nums">
                        {isWithheldRow(capability)
                          ? t("hidden")
                          : capability.readiness === null
                            ? t("notMeasured")
                            : `${capability.readiness}/100`}
                      </td>
                      <td className="py-3 text-right tabular-nums">
                        {isWithheldRow(capability)
                          ? t("hidden")
                          : capability.target === null
                            ? t("unavailable")
                            : `${capability.target}/100`}
                      </td>
                      <td className="py-3 text-right tabular-nums">
                        {capability.demand === null
                          ? t("unavailable")
                          : isWithheldCount(capability.demand)
                            ? t("hidden")
                            : counts.format(capability.demand)}
                      </td>
                      <td className="py-3 text-right tabular-nums">
                        {capability.mappedSupply === null
                          ? t("unavailable")
                          : isWithheldCount(capability.mappedSupply)
                            ? t("hidden")
                            : counts.format(capability.mappedSupply)}
                      </td>
                      <td className="py-3 text-right">
                        {/* The action is derived from the counts: withheld or unknown demand or supply withholds it too. */}
                        {isWithheldRow(capability) ? (
                          t("hidden")
                        ) : (
                          <span
                            className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${ACTION_STYLE[capability.action].tone}`}
                          >
                            {tAction(ACTION_STYLE[capability.action].labelKey)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-2 text-sm text-[var(--betty-text-muted)]">
              {t("pillars.empty", {
                pillar:
                  pillar.displayCopy === "unassigned"
                    ? tSourceCopy("readiness.unassigned")
                    : pillar.label,
              })}
            </p>
          )}
          <p className="mt-2 text-xs text-[var(--betty-text-muted)]">
            {t("pillars.skillsPending")}
          </p>
        </section>
      ))}
    </article>
  );
}

/**
 * Workbook exploration gallery (source: M3WorkbookExploration). One ranked
 * table per chart, top 10 rows; a tab whose panels would all be empty is not
 * offered. The source splits skills and learning exploration into two
 * payloads; BettyOS imports one country payload, so the gallery is unified.
 * No groups means the diagnostics payload has no charts (fail soft);
 * `isError` means the read failed for another reason, and the gallery says
 * so instead of reading as empty.
 */
export function BettyReadinessExploration({
  groups,
  isError = false,
}: {
  groups: ExplorationGroup[];
  isError?: boolean;
}) {
  const t = useTranslations("betty.readiness");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  if (isError) {
    return <p role="alert">{t("loadError")}</p>;
  }
  if (!groups.length) {
    return <p role="status">{t("exploration.empty")}</p>;
  }
  return (
    <div className="grid min-w-0 gap-4">
      {groups.map((group) => (
        <section key={group.id}>
          {group.title && <h2 className="mb-4 text-lg font-semibold">{group.title}</h2>}
          {group.description && (
            <p className="mb-4 text-sm text-[var(--betty-text-muted)]">{group.description}</p>
          )}
          <div className="grid min-w-0 gap-4 xl:grid-cols-2">
            {group.charts.map((chart) => (
              <article
                key={chart.id}
                className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
              >
                <h3 className="mb-4 font-semibold">
                  {chart.fallbackTitleIndex
                    ? tSourceCopy("readiness.exploration.chartFallback", {
                        count: chart.fallbackTitleIndex,
                      })
                    : chart.title}
                </h3>
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    {chart.fallbackTitleIndex
                      ? tSourceCopy("readiness.exploration.chartFallback", {
                          count: chart.fallbackTitleIndex,
                        })
                      : chart.title}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" className="pb-3 text-left">
                        {t("category")}
                      </th>
                      <th scope="col" className="pb-3 text-right">
                        {t("exploration.value")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {chart.rows.map((row) => (
                      <tr
                        key={row.fallbackIndex ?? row.label}
                        className="border-t border-[var(--betty-border)]"
                      >
                        <th scope="row" className="py-3 pr-4 text-left font-normal">
                          {row.fallbackIndex
                            ? tSourceCopy("readiness.exploration.diagnosticFallback", {
                                count: row.fallbackIndex,
                              })
                            : row.label}
                        </th>
                        <td className="py-3 text-right tabular-nums">
                          {chart.percentOnly
                            ? `${row.value.toFixed(1)}%`
                            : counts.format(row.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {chart.description && (
                  <p className="mt-3 text-sm text-[var(--betty-text-muted)]">{chart.description}</p>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** FDE is planned in the source — awaiting an FDE capability planning source. No figures are fabricated. */
export function BettyReadinessFde() {
  const t = useTranslations("betty.readiness");
  return (
    <article className="rounded-xl border border-[var(--betty-border)] p-5">
      <h2 className="font-semibold">{t("fdeTitle")}</h2>
      <p className="mt-2">{t("fdePlanned")}</p>
    </article>
  );
}
