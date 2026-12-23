"use client";

import { lazy, Suspense } from "react";
import type { MarketData } from "@/lib/betty/market";
import { marketNumber } from "@/lib/betty/market";
import { type FlowEntry, talentFlow } from "@/lib/betty/market-view";
import { BettyBarList, BettyBars } from "./betty-charts";
import { useMarketText } from "./betty-market-parts";

const FlowDiagram = lazy(() => import("./betty-market-flow-diagram"));

/** Employers hired from, the company, employers departed to. Two lists on a phone, net bars when too thin. */
export function MarketTalentFlow({ data, country }: { data: MarketData; country: string }) {
  const { t, number, country: place } = useMarketText();
  const { gained, lost, net, excluded, withheld } = talentFlow(data.slices.talentFlow ?? []);
  const name = (entry: FlowEntry) =>
    entry.employers > 1 ? t("flow.others", { count: entry.employers }) : entry.name;
  if (gained.entries.length + lost.entries.length < 2)
    return (
      <div className="grid gap-2">
        {net.length > 0 ? <MarketNetFlow net={net} /> : null}
        <p className="text-xs text-[var(--betty-text-faint)]">
          {t(net.length > 0 ? "flow.tooFew" : "flow.none")}
        </p>
      </div>
    );
  const trend = data.slices.workforceTrend?.[0];
  const hires = trend ? marketNumber(trend, "hire_count", true) : null;
  const departures = trend ? marketNumber(trend, "departure_count", true) : null;
  const hub = t("flow.company", { country: place(country) });
  const sides = [
    { key: "in", side: gained, title: t("flow.hiredFrom") },
    { key: "out", side: lost, title: t("flow.departedTo") },
  ];
  const listed = sides.map(({ key, side }) =>
    side.entries.map((entry) => ({ key: `${key}:${name(entry)}`, label: name(entry), entry })),
  );
  return (
    <>
      <div className="hidden min-w-0 md:block">
        <Suspense fallback={<div className="betty-skeleton h-128" />}>
          <FlowDiagram
            label={t("flow.diagram", { company: hub })}
            hub={{
              label: hub,
              detail: t("flow.totals", { gained: number(gained.total), lost: number(lost.total) }),
              net: t("flow.net", { change: number(gained.total - lost.total, "signed") }),
            }}
            sources={listed[0]!.map(({ key, label, entry }) => ({
              id: key,
              label,
              detail: t("flow.hiredCount", { count: number(entry.count) }),
            }))}
            targets={listed[1]!.map(({ key, label, entry }) => ({
              id: key,
              label,
              detail: t("flow.departedCount", { count: number(entry.count) }),
            }))}
          />
        </Suspense>
      </div>
      <div className="grid gap-3 md:hidden">
        {sides.map(({ key, title }, index) => (
          <BettyBarList
            key={key}
            label={title}
            title={title}
            metricLabel={t("metrics.people")}
            limit={6}
            format={number}
            items={listed[index]!.map((item) => ({
              key: item.key,
              label: item.label,
              value: item.entry.count,
              accent: false,
              neutral: item.entry.employers > 1,
            }))}
          />
        ))}
      </div>
      <p className="text-xs text-[var(--betty-text-faint)]">
        {[
          hires === null || departures === null
            ? t("flow.note")
            : t("flow.noteCoverage", {
                gained: number(gained.total),
                hires: number(hires),
                lost: number(lost.total),
                departures: number(departures),
              }),
          t("flow.cohorts"),
          excluded > 0 ? t("flow.excluded", { count: excluded }) : null,
          withheld ? t("flow.withheld") : null,
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
    </>
  );
}

/** Arrivals less departures per employer, in the import's order. */
export function MarketNetFlow({ net }: { net: ReturnType<typeof talentFlow>["net"] }) {
  const { t, number } = useMarketText();
  return (
    <>
      <BettyBars
        label={t("flow.netChart")}
        rows={net.map(({ name, value }) => ({ label: name, value }))}
        series={[{ key: "value", name: t("flow.netChange") }]}
        format={(value) => number(value)}
      />
      <ul className="sr-only">
        {net.map(({ row, name, value }) => (
          <li key={row.key}>
            {t("flow.netRow", { employer: name, change: number(value, "signed") })}
          </li>
        ))}
      </ul>
    </>
  );
}
