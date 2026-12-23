"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  buildSkillsGapQuadrant,
  type ReadinessData,
  type ReadinessDecisionKey,
} from "@/lib/betty/readiness";
import {
  DEFAULT_TARGET,
  capabilityComparison,
  capabilityGaps,
  capabilityLabel,
  readinessCapabilities,
  readinessText,
  topByDemand,
  type ReadinessPoint,
} from "@/lib/betty/readiness-view";
import { ReadinessBubbles, ReadinessRadar, oneDecimal } from "./betty-readiness-charts";
import {
  ReadinessNote,
  ReadinessPanel,
  ReadinessTable,
  useReadinessCell,
  type ReadinessTableRow,
} from "./betty-readiness-parts";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const GRID = "grid min-w-0 gap-4 md:grid-cols-2";
const MUTED = "text-xs text-[var(--betty-text-muted)]";

/** A scatter beside a table that names every dot; demand runs across and supply runs up. */
function BubblesWithTable({
  children,
  label,
  rows,
}: {
  children: ReactNode;
  label: string;
  rows: ReadinessTableRow[];
}) {
  const t = useTranslations("betty.readiness");
  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2 md:items-start">
      <div className="min-w-0">{children}</div>
      <ReadinessTable
        label={label}
        columns={[t("capability"), t("demandColumn"), t("supplyColumn"), t("decision")]}
        rows={rows}
      />
    </div>
  );
}

/** "A, B and 3 more" for the target notes. */
function useNameList() {
  const t = useTranslations("betty.readiness");
  return (names: string[]) => {
    const shown = names.slice(0, 4).join(", ");
    return names.length > 4
      ? t("gapTarget.more", { names: shown, count: names.length - 4 })
      : shown;
  };
}

export function ReadinessSnapshotTab({
  data,
  countryName,
}: {
  data: ReadinessData;
  countryName: string;
}) {
  const t = useTranslations("betty.readiness");
  const nameList = useNameList();
  const capabilities = readinessCapabilities(data);
  const gaps = capabilityGaps(capabilities);
  const order = new Map(capabilities.map((row, index) => [row.key, index]));
  const measured = gaps
    .filter((gap) => gap.gap !== null)
    .sort((a, b) => order.get(a.key)! - order.get(b.key)!);
  const defaults = measured.filter((gap) => gap.target === DEFAULT_TARGET);
  const unmeasured = gaps.filter((gap) => gap.gap === null && !gap.hidden);
  const comparison = capabilityComparison(capabilities);
  const points: ReadinessPoint[] = comparison.flatMap(({ label, demand, supply, action }) =>
    demand === null || supply === null
      ? []
      : [
          {
            label,
            x: demand,
            y: supply,
            z: Math.abs(demand - supply),
            group: action || t("unavailable"),
          },
        ],
  );
  const status = (gap: (typeof gaps)[number]) =>
    gap.hidden
      ? { label: t("hidden") }
      : gap.gap === null
        ? { label: t("notMeasured") }
        : gap.gap > 0
          ? { label: t("gapTarget.below"), tone: "watch" }
          : { label: t("gapTarget.met"), tone: "good" };
  return (
    <div className={GRID}>
      {measured.length ? (
        <ReadinessPanel title={t("panels.radar")}>
          <ReadinessRadar gaps={measured} />
          {defaults.length || unmeasured.length ? (
            <ul className="mt-3 grid gap-2">
              {defaults.length ? (
                <li className="flex flex-wrap items-center gap-2">
                  <span className="betty-chip">
                    {t("gapTarget.default", { target: DEFAULT_TARGET })}
                  </span>
                  <span className={MUTED}>
                    {defaults.length === measured.length
                      ? t("gapTarget.allDefault", { count: measured.length })
                      : t("gapTarget.someDefault", {
                          names: nameList(defaults.map((gap) => gap.label)),
                          count: defaults.length,
                        })}
                  </span>
                </li>
              ) : null}
              {unmeasured.length ? (
                <li className="flex flex-wrap items-center gap-2">
                  <span className="betty-chip">{t("notMeasured")}</span>
                  <span className={MUTED}>
                    {t("gapTarget.unmeasured", {
                      names: nameList(unmeasured.map((gap) => gap.label)),
                      count: unmeasured.length,
                    })}
                  </span>
                </li>
              ) : null}
            </ul>
          ) : null}
        </ReadinessPanel>
      ) : null}
      {gaps.length ? (
        <ReadinessPanel title={t("panels.gap")} wide={!measured.length}>
          <table className="betty-table">
            <caption className="sr-only">{t("panels.gap")}</caption>
            <thead>
              <tr>
                {[t("capability"), t("gapTarget.gap"), t("gapTarget.status")].map((column) => (
                  <th key={column} scope="col" className="text-left">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gaps.map((gap) => {
                const { label, tone } = status(gap);
                return (
                  <tr key={gap.key}>
                    <th scope="row" className="text-left">
                      {gap.label}
                    </th>
                    <td>{gap.gap === null ? t("missing") : oneDecimal.format(gap.gap)}</td>
                    <td>
                      <span className="betty-chip" data-tone={tone}>
                        {label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ReadinessNote>
            {t("notes.gap")}{" "}
            {defaults.length ? t("notes.defaultTarget", { target: DEFAULT_TARGET }) : null}
          </ReadinessNote>
        </ReadinessPanel>
      ) : null}
      {points.length ? (
        <ReadinessPanel title={t("panels.pressure")} wide>
          <BubblesWithTable
            label={t("panels.pressure")}
            rows={comparison.map((row) => ({
              key: row.key,
              cells: [
                row.label,
                row.demand === null
                  ? t(row.demandHidden ? "hidden" : "missing")
                  : counts.format(row.demand),
                row.supply === null
                  ? t(row.supplyHidden ? "hidden" : "missing")
                  : counts.format(row.supply),
                // A decision reads demand against supply, so it is withheld with either one.
                row.demand === null || row.supply === null
                  ? t("notMeasured")
                  : row.action || t("missing"),
              ],
            }))}
          >
            <ReadinessBubbles
              title={t("pressure.title")}
              points={points}
              xLabel={t("demandAxis")}
              yLabel={t("supplyAxis")}
              sizeLabel={t("pressure.size")}
              formatX={(value) => counts.format(value)}
              formatY={(value) => counts.format(value)}
            />
          </BubblesWithTable>
          <ReadinessNote>
            {t("notes.pressure", { count: points.length, country: countryName })}
          </ReadinessNote>
        </ReadinessPanel>
      ) : null}
    </div>
  );
}

const FEASIBILITY_TONE: Record<string, string> = { high: "good", medium: "watch", low: "risk" };

export function ReadinessDemandSupplyTab({ data }: { data: ReadinessData }) {
  const t = useTranslations("betty.readiness");
  const tDecision = useTranslations("betty.sourceCopy.readiness.decisions");
  const cell = useReadinessCell();
  const capabilities = readinessCapabilities(data);
  const quadrant = buildSkillsGapQuadrant(capabilities);
  const percent = (value: number) => `${value.toFixed(1)}%`;
  const score = (value: number) => `${oneDecimal.format(value)}/100`;
  const decision = (key: ReadinessDecisionKey) => tDecision(key);
  return (
    <div className={GRID}>
      <ReadinessPanel title={t("panels.decision")} wide>
        {quadrant.displayed.length ? (
          <BubblesWithTable
            label={t("panels.decision")}
            rows={quadrant.displayed.map((point) => ({
              key: point.capability,
              cells: [
                point.capability,
                percent(point.demandIndex),
                <span key="supply">
                  {percent(point.supplyIndex)}
                  <span className="sr-only">
                    {` (${t("quadrant.size")}: ${counts.format(point.supply)})`}
                  </span>
                </span>,
                decision(point.decision),
              ],
            }))}
          >
            <ReadinessBubbles
              title={t("quadrant.title")}
              points={quadrant.displayed.map((point) => ({
                label: point.capability,
                x: point.demandIndex,
                y: point.supplyIndex,
                z: point.supply,
                group: decision(point.decision),
              }))}
              xLabel={t("quadrant.demand")}
              yLabel={t("quadrant.supply")}
              sizeLabel={t("quadrant.size")}
              formatX={percent}
              formatY={percent}
            />
          </BubblesWithTable>
        ) : (
          <p role="status" className="text-sm">
            {t("quadrant.pending")}
          </p>
        )}
        <ReadinessNote>
          {quadrant.displayed.length ? t("quadrant.note") : null}{" "}
          {quadrant.unplotted ? t("quadrant.unplotted", { count: quadrant.unplotted }) : null}{" "}
          {quadrant.withheld ? t("quadrant.withheld", { count: quadrant.withheld }) : null}
        </ReadinessNote>
      </ReadinessPanel>
      {capabilities.length ? (
        <ReadinessPanel title={t("panels.intervention")} wide>
          <ReadinessTable
            label={t("panels.intervention")}
            columns={[
              t("capability"),
              t("levers.feasibility"),
              t("levers.build"),
              t("levers.buy"),
              t("levers.borrow"),
              t("levers.rent"),
              t("levers.action"),
            ]}
            rows={topByDemand(capabilities).map((row) => {
              const feasibility = readinessText(row, "intervention_feasibility");
              const tone = FEASIBILITY_TONE[feasibility.toLowerCase()];
              const text = (field: string) => readinessText(row, field) || cell(row, field);
              return {
                key: row.key,
                cells: [
                  capabilityLabel(row),
                  tone ? (
                    <span key="feasibility" className="betty-chip" data-tone={tone}>
                      {feasibility}
                    </span>
                  ) : (
                    text("intervention_feasibility")
                  ),
                  cell(row, "build_capacity_score", score),
                  cell(row, "buy_market_supply_score", score),
                  cell(row, "borrow_partner_score", score),
                  cell(row, "rent_vendor_score", score),
                  text("recommended_action"),
                ],
              };
            })}
          />
          <ReadinessNote>{t("notes.levers")}</ReadinessNote>
        </ReadinessPanel>
      ) : null}
    </div>
  );
}
