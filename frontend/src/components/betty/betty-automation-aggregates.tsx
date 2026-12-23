"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";

import { marketNumber, type MarketRow } from "@/lib/betty/market";
import {
  LEVERS,
  planningMetric,
  type Lever,
  type PlanningData,
} from "@/lib/betty/planning";
import type { PlanningPanel } from "@/lib/betty/planning-panels";
import type { PlanningSimulatorState } from "./betty-planning";

type AggregatePanelId = "bridge" | "inflow" | "outflow" | "leverMix" | "leverOwners";
const AGGREGATE_PANEL_IDS = new Set<string>([
  "bridge",
  "inflow",
  "outflow",
  "leverMix",
  "leverOwners",
]);

const LEVER_COLORS: Record<Lever, string> = {
  build: "var(--betty-series-1)",
  buy: "var(--betty-series-2)",
  borrow: "var(--betty-series-3)",
  rent: "var(--betty-series-4)",
  bot: "var(--betty-series-5)",
};

type AggregatePanelProps = {
  panel: PlanningPanel;
  rows: MarketRow[];
  data: PlanningData;
  simulator: PlanningSimulatorState;
};

export function renderBettyAutomationPanel(
  panel: PlanningPanel,
  rows: MarketRow[],
  data: PlanningData,
  simulator: PlanningSimulatorState,
): ReactNode | undefined {
  if (!AGGREGATE_PANEL_IDS.has(panel.id)) return undefined;
  return (
    <BettyAutomationAggregatePanel
      panel={panel}
      rows={rows}
      data={data}
      simulator={simulator}
    />
  );
}

function BettyAutomationAggregatePanel({ panel, rows, data, simulator }: AggregatePanelProps) {
  const flow = data.slices.joinerFlow ?? [];
  const mix =
    flow.length === LEVERS.length &&
    flow.every(
      (row, index) => !row.withheld && row.key === LEVERS[index] && planningMetric(row) !== null,
    )
      ? simulator.mix
      : null;
  switch (panel.id as AggregatePanelId) {
    case "bridge":
      return <BridgePanel />;
    case "inflow":
      return <FlowBars panelId="inflow" rows={mix ? rows : []} />;
    case "outflow":
      return <FlowBars panelId="outflow" rows={rows} />;
    case "leverMix":
      return <LeverMixPanel mix={mix} />;
    case "leverOwners":
      return <LeverOwnersPanel data={data} mix={mix} />;
    default:
      return null;
  }
}

function PanelFrame({
  id,
  children,
}: {
  id: AggregatePanelId;
  children: ReactNode;
}) {
  const t = useTranslations("betty.planning");
  return (
    <article
      aria-label={t("panels." + id)}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("panels." + id)}</h2>
      {children}
    </article>
  );
}

function EmptyPanelValue() {
  const t = useTranslations("betty.planning");
  return <p className="text-sm text-[var(--betty-text-muted)]">{t("unavailable")}</p>;
}

function BridgePanel() {
  const t = useTranslations("betty.planning");
  return (
    <PanelFrame id="bridge">
      <p className="text-sm text-[var(--betty-text-muted)]">{t("producerUnavailable")}</p>
    </PanelFrame>
  );
}

function FlowBars({ panelId, rows }: { panelId: "inflow" | "outflow"; rows: MarketRow[] }) {
  const t = useTranslations("betty.planning");
  const isCount = panelId === "inflow";
  const flowLabel = (row: MarketRow) => {
    if (row.values._pooled === true) {
      return /remaining/i.test(String(row.values.label)) ? t("tail") : t("pooled");
    }
    const label = String(row.values.label ?? "").toLowerCase();
    if ((LEVERS as readonly string[]).includes(label)) return t("labels." + label);
    if (label === "voluntary") return t("labels.voluntary");
    if (label === "involuntary") return t("labels.involuntary");
    return t("unavailable");
  };
  const measures = rows.map((row) => ({
    row,
    label: flowLabel(row),
    value: marketNumber(row, isCount ? "count" : "value", isCount),
    display: planningMetric(row),
  }));
  // Suppress the entire chart, including geometry, for a partial or masked split.
  const complete =
    measures.length === (isCount ? LEVERS.length : 2) &&
    measures.every(
      ({ row, value, display }) => !row.withheld && value !== null && value > 0 && display !== null,
    );
  const maximum = Math.max(0, ...measures.map((entry) => entry.value ?? 0));

  return (
    <PanelFrame id={panelId}>
      {!complete ? (
        <EmptyPanelValue />
      ) : (
        <ul className="grid gap-3">
          {measures.map(({ row, label, value, display }) => (
            <li
              key={row.key}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
            >
              <span className="break-words text-sm">{label}</span>
              <strong className="text-right text-sm tabular-nums">
                {display ?? t(row.withheld ? "hidden" : "missing")}
              </strong>
              <span
                aria-hidden="true"
                className="col-span-2 block h-2 rounded bg-[var(--betty-border)]"
              >
                <span
                  className="block h-full rounded bg-[var(--betty-accent-500)]"
                  style={{
                    width: value === null || maximum === 0 ? "0%" : (value / maximum) * 100 + "%",
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </PanelFrame>
  );
}

function leverKey(label: unknown): Lever | null {
  const candidate = String(label ?? "").trim().toLowerCase();
  return (LEVERS as readonly string[]).includes(candidate) ? (candidate as Lever) : null;
}

function LeverMixPanel({ mix }: { mix: PlanningSimulatorState["mix"] }) {
  const t = useTranslations("betty.planning");
  const locale = useLocale();
  const format = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  return (
    <PanelFrame id="leverMix">
      {!mix ? (
        <EmptyPanelValue />
      ) : (
        <div className="grid gap-4">
          <div
            aria-hidden="true"
            className="flex h-7 overflow-hidden rounded-full bg-[var(--betty-border)]"
          >
            {LEVERS.map((lever) => {
              const share = Math.max(0, mix[lever]);
              return (
                <span
                  key={lever}
                  style={{ width: Math.min(100, share) + "%", backgroundColor: LEVER_COLORS[lever] }}
                />
              );
            })}
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {LEVERS.map((lever) => {
              return (
                <li key={lever} className="flex min-w-0 items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 break-words">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: LEVER_COLORS[lever] }}
                    />
                    {t("labels." + lever)}
                  </span>
                  <strong className="shrink-0 tabular-nums">{format.format(mix[lever])}%</strong>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </PanelFrame>
  );
}

function LeverOwnersPanel({
  data,
  mix,
}: {
  data: PlanningData;
  mix: PlanningSimulatorState["mix"];
}) {
  const t = useTranslations("betty.planning");
  const locale = useLocale();
  const format = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const countByLever = new Map<Lever, MarketRow>();
  for (const row of mix ? (data.slices.joinerFlow ?? []) : []) {
    const lever = leverKey(row.values.label);
    if (lever) countByLever.set(lever, row);
  }

  return (
    <PanelFrame id="leverOwners">
      <ul className="divide-y divide-[var(--betty-border)]">
        {LEVERS.map((lever) => {
          const allocatedRow = countByLever.get(lever);
          const share = mix ? format.format(mix[lever]) + "%" : null;
          const count = allocatedRow ? planningMetric(allocatedRow) : null;
          const countLabel = count ?? t(allocatedRow?.withheld ? "hidden" : "missing");
          return (
            <li
              key={lever}
              className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,1fr)_minmax(8rem,1fr)] sm:items-center"
            >
              <div className="flex min-w-0 items-center justify-between gap-3 sm:flex-col sm:items-start sm:gap-1">
                <strong className="break-words">{t("labels." + lever)}</strong>
                <span className="text-sm text-[var(--betty-text-muted)]">{t("unavailable")}</span>
              </div>
              <div className="flex justify-between gap-3 text-sm sm:flex-col sm:items-start sm:gap-1">
                <span className="text-[var(--betty-text-muted)]">{t("panels.leverMix")}</span>
                <span className="tabular-nums">{share ?? t("missing")}</span>
              </div>
              <div className="flex justify-between gap-3 text-sm sm:flex-col sm:items-start sm:gap-1">
                <span className="text-[var(--betty-text-muted)]">{t("panels.inflow")}</span>
                <span className="tabular-nums">{countLabel}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("owners.pending")}</p>
    </PanelFrame>
  );
}
