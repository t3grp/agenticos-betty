"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  READINESS_RULE_ACTIONS,
  isWithheldOperandRow,
  type ReadinessPillar,
  type ReadinessPillars,
  type ReadinessRuleAction,
} from "@/lib/betty/readiness";
import { BettyState } from "./betty-state";
import { ReadinessPanel } from "./betty-readiness-parts";

const [TRAIN, HIRE, BORROW_RENT, AT_RISK, ON_TRACK, NOT_ASSESSED] = READINESS_RULE_ACTIONS;
/** Labels are catalog copy; the data value only keys the lookup. Purple is never a status. */
const ACTIONS: Record<ReadinessRuleAction, { labelKey: string; tone?: string }> = {
  [TRAIN]: { labelKey: "train", tone: "good" },
  [HIRE]: { labelKey: "hire", tone: "info" },
  [BORROW_RENT]: { labelKey: "borrowRent", tone: "watch" },
  [AT_RISK]: { labelKey: "atRisk", tone: "risk" },
  [ON_TRACK]: { labelKey: "onTrack" },
  [NOT_ASSESSED]: { labelKey: "notAssessed" },
};
const GAP_ACTIONS = [TRAIN, HIRE, BORROW_RENT, AT_RISK] as const;
const MUTED = "text-xs text-[var(--betty-text-muted)]";

const isWithheldRow = (row: ReadinessPillar["capabilities"][number]) =>
  isWithheldOperandRow(row.demand, row.mappedSupply);

/** Fully visible rows with one call, so a withheld row's call cannot be worked out from a total. */
const visibleCount = (pillars: ReadinessPillar[], action: ReadinessRuleAction) =>
  pillars
    .flatMap((pillar) => pillar.capabilities)
    .filter((row) => row.action === action && !isWithheldRow(row)).length;

/**
 * Capabilities by pillar with the draft call for each: one summary row per pillar, and one pillar
 * opens at a time. `pillars === null` means the tables are not imported yet; `isError` means the
 * read failed. Per-skill drill-down needs person rows, which the importer drops.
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
  const tSource = useTranslations("betty.sourceCopy.readiness");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  if (isError || !pillars) {
    return (
      <ReadinessPanel title={t("pillars.title")}>
        <BettyState kind={isError ? "error" : "planned"} title={t("pillars.title")}>
          {t(isError ? "loadError" : "pillars.pending")}
        </BettyState>
      </ReadinessPanel>
    );
  }
  const name = (pillar: ReadinessPillar) =>
    pillar.displayCopy === "unassigned" ? tSource("unassigned") : pillar.label;
  const withheld = pillars.pillars.flatMap((pillar) =>
    pillar.capabilities.filter(isWithheldRow),
  ).length;
  const selected = pillars.pillars.find((pillar) => pillar.key === selectedKey);
  return (
    <ReadinessPanel
      title={t("pillars.title")}
      description={t("pillars.description")}
      action={
        pillars.draft ? (
          <span className="betty-chip" data-tone="watch">
            {t("pillars.draft")}
          </span>
        ) : undefined
      }
    >
      <div className="grid min-w-0 gap-4">
        <p className={MUTED}>
          {pillars.draft ? t("pillars.draftNote") : null}{" "}
          {t("pillars.totals", {
            totals: GAP_ACTIONS.map(
              (action) =>
                `${visibleCount(pillars.pillars, action)} ${tAction(ACTIONS[action].labelKey)}`,
            ).join(", "),
          })}{" "}
          {withheld ? t("pillars.withheldRows", { count: withheld }) : null}
        </p>
        <div className="min-w-0 overflow-x-auto">
          <table className="betty-table">
            <caption className="sr-only">{t("pillars.title")}</caption>
            <thead>
              <tr>
                {[
                  t("pillars.pillar"),
                  t("pillars.capabilities"),
                  t("pillars.mean"),
                  ...GAP_ACTIONS.map((action) => tAction(ACTIONS[action].labelKey)),
                  t("pillars.detail"),
                ].map((column) => (
                  <th key={column} scope="col" className="text-left">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pillars.pillars.map((pillar) => {
                const open = pillar.key === selectedKey;
                return (
                  <tr key={pillar.key}>
                    <th scope="row" className="text-left">
                      {name(pillar)}
                    </th>
                    <td>{pillar.capabilities.length}</td>
                    <td>
                      {pillar.averageReadiness === null
                        ? t("notMeasured")
                        : t("pillars.average", {
                            average: pillar.averageReadiness,
                            measured: pillar.measuredCount,
                          })}
                    </td>
                    {GAP_ACTIONS.map((action) => (
                      <td key={action}>{visibleCount([pillar], action)}</td>
                    ))}
                    <td>
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={t(open ? "pillars.hideOne" : "pillars.viewOne", {
                          pillar: name(pillar),
                        })}
                        onClick={() => setSelectedKey(open ? null : pillar.key)}
                        className={`min-h-8 rounded-[8px] border px-2.5 text-sm font-medium pointer-coarse:min-h-11 ${open ? "border-transparent bg-[var(--betty-accent-600)] text-white" : "border-[var(--betty-border-strong)] bg-[var(--betty-surface)] shadow-[var(--betty-shadow-card)]"}`}
                      >
                        {t(open ? "pillars.hide" : "pillars.view")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {selected ? (
          <section
            aria-label={name(selected)}
            className="grid min-w-0 gap-3 rounded-2xl bg-[var(--betty-page)] p-4"
          >
            <div className="grid gap-1">
              <h3 className="text-[13px] font-semibold">{name(selected)}</h3>
              <p className="text-[13px] text-[var(--betty-text-muted)]">
                {selected.displayCopy === "unassigned"
                  ? tSource("unassignedDescription")
                  : selected.description}
              </p>
            </div>
            <PillarCapabilities pillar={selected} name={name(selected)} />
          </section>
        ) : null}
      </div>
    </ReadinessPanel>
  );
}

function PillarCapabilities({ pillar, name }: { pillar: ReadinessPillar; name: string }) {
  const t = useTranslations("betty.readiness");
  const tAction = useTranslations("betty.readiness.ruleActions");
  if (!pillar.capabilities.length)
    return (
      <p className="text-[13px] text-[var(--betty-text-muted)]">
        {t("pillars.empty", { pillar: name })}
      </p>
    );
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="betty-table">
        <caption className="sr-only">{t("pillars.table", { pillar: name })}</caption>
        <thead>
          <tr>
            {[t("capability"), t("pillars.readiness"), t("pillars.call"), t("pillars.why")].map(
              (column) => (
                <th key={column} scope="col" className="text-left">
                  {column}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {pillar.capabilities.map((row) => {
            // The call is derived from the counts, so a withheld count withholds it as well.
            const hidden = isWithheldRow(row);
            const action = ACTIONS[row.action];
            return (
              <tr key={row.capabilityKey}>
                <th scope="row" className="text-left">
                  {row.capability}
                </th>
                <td>
                  {hidden
                    ? t("hidden")
                    : row.readiness === null
                      ? t("notMeasured")
                      : `${row.readiness}/100`}
                </td>
                <td>
                  <span className="betty-chip" data-tone={hidden ? undefined : action.tone}>
                    {hidden ? t("hidden") : tAction(action.labelKey)}
                  </span>
                </td>
                <td className={MUTED}>{hidden ? t("missing") : row.reason || t("missing")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
