"use client";

import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { BETTY_COUNTRIES } from "@/lib/betty/scope";
import type { ReadinessData, ReadinessPillars } from "@/lib/betty/readiness";
import {
  adjacencyPairs,
  breadthBuckets,
  capabilityComparison,
  capabilityDepth,
  capabilityHolders,
  capabilityLabel,
  careerBands,
  evidenceMix,
  evidencePoints,
  outOfScopeRows,
  peerBenchmark,
  proficiencyRows,
  readableLabel,
  readinessCapabilities,
  readinessFigure,
  readinessText,
  specialistShares,
  topByDemand,
} from "@/lib/betty/readiness-view";
import { BettyBarList, BettyBars, BettyDonut } from "./betty-charts";
import {
  PairedMeasures,
  PeerTreemap,
  ReadinessBubbles,
  ReadinessFunnel,
  oneDecimal,
} from "./betty-readiness-charts";
import { ReadinessFlow } from "./betty-readiness-flow";
import { ReadinessScopeMatrix } from "./betty-readiness-matrix";
import {
  ReadinessNote,
  ReadinessPanel,
  ReadinessTable,
  SectionBand,
  useReadinessCell,
} from "./betty-readiness-parts";
import { BettyReadinessPillars } from "./betty-readiness-pillars";
import { CapabilityTerrain } from "./terrain/capability-terrain";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const count = (value: number) => counts.format(value);
const percent = (value: number) => `${value.toFixed(1)}%`;
const MUTED = "text-[var(--betty-text-muted)]";
const TIER_TONE = { healthy: "good", watch: "watch", risk: "risk" } as const;
const COUNTRIES = BETTY_COUNTRIES.map(({ code }) => code as string);
const PINK = "#fb64b6";
const YELLOW = "#fdc700";

type PanelEntry = {
  key: string;
  shown: boolean;
  wide?: boolean;
  render: (wide: boolean) => ReactNode;
};

/** An odd last half-width panel before a wide one (or the end) is widened, so no row is half empty. */
function layoutPanels(entries: PanelEntry[]) {
  const shown = entries.filter((entry) => entry.shown);
  let half = 0;
  return shown.map((entry, index) => {
    if (entry.wide) {
      half = 0;
      return { ...entry, wide: true };
    }
    half += 1;
    const next = shown[index + 1];
    return { ...entry, wide: half % 2 === 1 && (!next || next.wide === true) };
  });
}

export function ReadinessCapabilityTab({
  data,
  country,
  pillars,
  pillarsError,
}: {
  data: ReadinessData;
  country: string;
  pillars: ReadinessPillars | null | undefined;
  pillarsError: boolean;
}) {
  const t = useTranslations("betty.readiness");
  const cell = useReadinessCell();
  const capabilities = readinessCapabilities(data);
  const comparison = capabilityComparison(capabilities).filter(
    (row) => row.demand !== null || row.supply !== null,
  );
  const depth = capabilityDepth(capabilities);
  const specialists = specialistShares(capabilities);
  const points = evidencePoints(capabilities);
  const bands = careerBands(data);
  const breadth = breadthBuckets(data);
  const adjacency = adjacencyPairs(data);
  const holders = capabilityHolders(data);
  const mix = evidenceMix(data);
  const mixItems = mix.rows.map(({ label, value }) => ({
    key: label,
    label: /^assess/i.test(label)
      ? t("evidence.assessed")
      : /^self/i.test(label)
        ? t("evidence.selfReported")
        : readableLabel(label),
    value,
  }));
  const outOfScope = outOfScopeRows(data);
  const topRows = topByDemand(capabilities);
  const scoreText = (value: number) => `${oneDecimal.format(value)}/100`;
  const topOf = (shown: number, of: number) =>
    of > shown ? ` ${t("notes.topOf", { shown, count: of })}` : "";

  const panels = layoutPanels([
    {
      key: "roleFamily",
      shown: comparison.length > 0,
      render: (wide) => (
        <ReadinessPanel
          title={t("panels.roleFamily")}
          description={t("notes.capabilityBasis")}
          wide={wide}
        >
          <PairedMeasures
            items={comparison.map((row) => ({
              key: row.key,
              label: row.label,
              values: [
                { name: t("demandAxis"), value: row.demand, hidden: row.demandHidden },
                { name: t("supplyAxis"), value: row.supply, hidden: row.supplyHidden },
              ],
            }))}
          />
        </ReadinessPanel>
      ),
    },
    {
      key: "scopeMatrix",
      shown: capabilities.length > 0,
      render: (wide) => <ReadinessScopeMatrix data={data} wide={wide} />,
    },
    {
      key: "depth",
      shown: depth.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.depth")} description={t("notes.depth")} wide={wide}>
          <BettyBars
            label={t("panels.depth")}
            rows={depth.map(({ label, deep, adequate }) => ({ label, deep, adequate }))}
            series={[
              { key: "deep", name: t("depth.deep") },
              { key: "adequate", name: t("depth.adequate") },
            ]}
            max={100}
            format={percent}
            rowHeader={t("capability")}
          />
          <ul className={`mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs ${MUTED}`}>
            {depth.map(({ label, tier }) => (
              <li key={label} className="flex items-center gap-2">
                {label}
                <span className="betty-chip" data-tone={TIER_TONE[tier]}>
                  {t(`depth.${tier}`)}
                </span>
              </li>
            ))}
          </ul>
        </ReadinessPanel>
      ),
    },
    {
      key: "specialist",
      shown: specialists.rows.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.specialist")} wide={wide}>
          <p className={`mb-3 text-xs font-medium ${MUTED}`}>{t("specialist.title")}</p>
          <BettyBars
            label={t("specialist.title")}
            rows={specialists.rows}
            series={[{ key: "share", name: t("specialist.title"), color: "var(--betty-chart-1)" }]}
            max={100}
            height={288}
            format={percent}
            rowHeader={t("capability")}
          />
          <ReadinessNote>
            {t("notes.specialist")}
            {topOf(specialists.rows.length, specialists.of)}
          </ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "peer",
      shown: Object.values(data.peers).some((rows) => rows.length > 0),
      wide: true,
      render: () => <PeerBenchmark peers={data.peers} country={country} />,
    },
    {
      key: "confidence",
      shown: points.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.confidence")} wide={wide}>
          <ReadinessBubbles
            title={t("evidence.title")}
            points={points}
            xLabel={t("evidence.age")}
            yLabel={t("evidence.confidence")}
            sizeLabel={t("evidence.lowSignal")}
            formatX={count}
            formatY={(value) => `${count(value)}/100`}
            rowHeader={t("capability")}
            headline={{
              value: `${count(points.reduce((sum, point) => sum + point.y, 0) / points.length)}/100`,
              caption: t("evidence.average"),
            }}
          />
          <ReadinessNote>{t("notes.evidence")}</ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "career",
      shown: bands.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.career")} wide={wide}>
          <ReadinessFunnel title={t("career.title")} stages={bands} />
          <ReadinessNote>
            {t("notes.career", {
              bands: bands
                .map(
                  ({ label, people }) =>
                    `${label} ${people === null ? t("hidden") : count(people)}`,
                )
                .join(" · "),
            })}
          </ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "breadth",
      shown: breadth.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.breadth")} wide={wide}>
          <p className={`mb-3 text-xs font-medium ${MUTED}`}>{t("breadth.title")}</p>
          <BettyBars
            label={t("breadth.summary", {
              values: breadth.map(({ label, value }) => `${label}: ${count(value)}`).join(", "),
            })}
            columns
            height={224}
            rows={breadth}
            series={[{ key: "value", name: t("people"), color: PINK }]}
            format={count}
          />
          <ReadinessNote>{t("notes.breadth")}</ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "adjacency",
      shown: adjacency.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.adjacency")} wide={wide}>
          <div className="rounded-[10px] bg-[var(--betty-page)] p-2">
            <p className={`px-2.5 pt-1 pb-4 text-right text-xs ${MUTED}`}>{t("people")}</p>
            <BettyBarList
              label={t("panels.adjacency")}
              limit={8}
              format={count}
              items={adjacency.map(({ label, value }) => ({ key: label, label, value }))}
            />
          </div>
          <ReadinessNote>{t("notes.adjacency")}</ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "risk",
      shown: holders.rows.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.risk")} wide={wide}>
          <p className={`mb-3 text-xs font-medium ${MUTED}`}>{t("risk.title")}</p>
          <BettyBars
            label={t("risk.title")}
            rows={holders.rows.map(({ label, value }) => ({ label, value }))}
            series={[{ key: "value", name: t("people"), color: YELLOW }]}
            height={288}
            format={count}
            rowHeader={t("capability")}
          />
          <ReadinessNote>
            {t("notes.risk")}
            {topOf(holders.rows.length, holders.of)}
          </ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "evidence",
      shown: mix.rows.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.evidence")} wide={wide}>
          {mix.complete ? (
            <BettyDonut label={t("panels.evidence")} format={count} items={mixItems} />
          ) : (
            <BettyBarList
              label={t("panels.evidence")}
              metricLabel={t("people")}
              format={count}
              items={mixItems}
            />
          )}
          <ReadinessNote>
            {mix.complete ? null : `${t("evidence.partial")} `}
            {t("notes.mix")}
          </ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "outOfScope",
      shown: outOfScope.length > 0,
      render: (wide) => (
        <ReadinessPanel title={t("panels.outOfScope")} wide={wide}>
          <ReadinessTable
            label={t("panels.outOfScope")}
            columns={[t("skill"), t("proficiency"), t("people"), t("classification")]}
            rows={outOfScope.map((row) => ({
              key: row.key,
              cells: [
                capabilityLabel(row),
                readinessText(row, "proficiency_level") || t("missing"),
                cell(row, "people_count"),
                readableLabel(readinessText(row, "classification_status")) || t("missing"),
              ],
            }))}
          />
          <ReadinessNote>{t("notes.outOfScope")}</ReadinessNote>
        </ReadinessPanel>
      ),
    },
    {
      key: "flow",
      shown: proficiencyRows(data).some((row) => readinessFigure(row, "people_count") !== null),
      wide: true,
      render: () => (
        <ReadinessPanel title={t("panels.flow")} description={t("notes.flowBasis")} wide>
          <ReadinessFlow data={data} />
        </ReadinessPanel>
      ),
    },
    {
      key: "availability",
      shown: topRows.length > 0,
      wide: true,
      render: () => (
        <ReadinessPanel title={t("panels.availability")} wide>
          <ReadinessTable
            label={t("panels.availability")}
            columns={[
              t("capability"),
              t("availability.mapped"),
              t("availability.specialists"),
              t("availability.validated"),
              t("availability.evidence"),
              t("availability.freshness"),
              t("availability.confidence"),
            ]}
            rows={topRows.map((row) => ({
              key: row.key,
              cells: [
                capabilityLabel(row),
                cell(row, "mapped_supply"),
                cell(row, "specialist_supply"),
                cell(row, "validated_supply"),
                cell(row, "evidence_confidence_score", scoreText),
                cell(row, "evidence_freshness_days", (days) => t("availability.days", { days })),
                cell(row, "confidence_score", scoreText),
              ],
            }))}
          />
          <ReadinessNote>{t("notes.availability")}</ReadinessNote>
        </ReadinessPanel>
      ),
    },
  ]);

  return (
    <div className="grid min-w-0 gap-4">
      {pillars !== undefined || pillarsError ? (
        <BettyReadinessPillars pillars={pillars ?? null} isError={pillarsError} />
      ) : null}
      {capabilities.length ? (
        <CapabilityTerrain
          key={country}
          rows={proficiencyRows(data).map((row) => ({
            capability: capabilityLabel(row),
            level: readinessText(row, "proficiency_level"),
            people: readinessFigure(row, "people_count"),
          }))}
        />
      ) : null}
      <SectionBand label={t("band")} />
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {panels.map(({ key, wide, render }) => (
          <Fragment key={key}>{render(wide)}</Fragment>
        ))}
      </div>
    </div>
  );
}

function PeerBenchmark({ peers, country }: { peers: ReadinessData["peers"]; country: string }) {
  const t = useTranslations("betty.readiness");
  const { summary, leaves, of } = peerBenchmark(peers, COUNTRIES);
  const ordered = [country, ...COUNTRIES.filter((code) => code !== country)];
  const shown = new Set(leaves.map((leaf) => leaf.label)).size;
  return (
    <ReadinessPanel title={t("panels.peer")} wide>
      <div className="grid gap-4">
        <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {summary.map((entry) => (
            <div
              key={entry.country}
              className={`rounded-[10px] border bg-[var(--betty-surface)] p-3 shadow-[var(--betty-shadow-card)] ${entry.country === country ? "border-[var(--betty-focus)]" : "border-[var(--betty-border-strong)]"}`}
            >
              <dt className={`text-[11px] font-semibold ${MUTED}`}>
                {entry.country === country
                  ? t("peers.selected", { country: entry.country })
                  : entry.country}
              </dt>
              <dd className="mt-1 text-sm font-semibold">
                {entry.mapped === null
                  ? t(entry.reported ? "peers.withheld" : "peers.none")
                  : t("peers.mapped", { count: entry.mapped })}
              </dd>
              {entry.reported ? (
                <dd className={`mt-1 text-xs ${MUTED}`}>
                  {t("peers.detail", {
                    depth: entry.depth === null ? t("hidden") : oneDecimal.format(entry.depth),
                    known: entry.specialistShare === null ? "no" : "yes",
                    share: entry.specialistShare ?? 0,
                  })}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
        {leaves.length ? (
          <PeerTreemap
            label={t("peers.chart")}
            leaves={leaves}
            countries={ordered}
            columns={[t("peers.leaf"), t("people")]}
          />
        ) : null}
        {of > shown ? (
          <p className={`text-xs ${MUTED}`}>{t("peers.topOf", { shown, count: of })}</p>
        ) : null}
      </div>
    </ReadinessPanel>
  );
}
