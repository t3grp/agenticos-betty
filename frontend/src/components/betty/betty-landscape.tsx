"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useBettyLandscape } from "@/hooks/use-betty-landscape";
import { useBettyLandscapeRollups } from "@/hooks/use-betty-landscape-rollups";
import { useBettyLandscapeSnapshots } from "@/hooks/use-betty-landscape-overlays";
import {
  attachLandscapeMixRollups,
  type LandscapeData,
  type LandscapePoint,
} from "@/lib/betty/landscape";
import { buildLandscapeMixPoints, industryClusterLabel } from "@/lib/betty/landscape-tables";
import { buildMappedRoleFamilies, splitUnknownCategories } from "@/lib/betty/landscape-supplements";
import { BETTY_COUNTRIES, parseBettyScope, type BettyScope } from "@/lib/betty/scope";

import { AxisBars, RankedBars, ShareDonut, unitFormat, type ChartItem } from "./betty-exec-charts";
import { Panel, WIDE } from "./betty-exec-parts";
import {
  LandscapeMatrix,
  LandscapePyramidOverlay,
  LandscapeStructure,
} from "./betty-landscape-charts";
import { LandscapeDecisionField } from "./betty-landscape-decision";
import {
  LandscapeAtp,
  LandscapeContent,
  LandscapeContractorPanel,
  LandscapeHero,
  LandscapeLifecycle,
  LandscapeMdRatio,
  LandscapeRoleDemand,
} from "./betty-landscape-extra";
import { BettyPageSkeleton, BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

const TABS = ["shape", "organization", "risk"] as const;
type LandscapeTab = (typeof TABS)[number];

type PanelSpec = {
  key: string;
  unit: "count" | "percent";
  form: "ranked" | "bars" | "columns" | "donut";
  metric: "share" | "headcount" | "people" | "span";
  limit?: number;
  /** Counted for the whole country even when a sector is picked. */
  countryOnly?: boolean;
  described?: boolean;
  /** Categories that name missing data are stated as one total, not ranked. */
  known?: boolean;
  noted?: boolean;
};
const share = (key: string, extra: Partial<PanelSpec> = {}): PanelSpec => ({
  key,
  unit: "percent",
  form: "ranked",
  metric: "share",
  ...extra,
});
const headcount = (key: string, extra: Partial<PanelSpec> = {}): PanelSpec => ({
  ...share(key),
  unit: "count",
  metric: "headcount",
  limit: 10,
  ...extra,
});
const PANELS = {
  partner: share("partner", { limit: Infinity, countryOnly: true, known: true, noted: true }),
  pyramids: [
    headcount("career", { form: "bars", described: true }),
    share("management", { form: "bars", countryOnly: true, described: true }),
  ],
  beforeFlow: [
    share("workforce", { form: "donut" }),
    share("employeeType", { known: true }),
    share("jobFamily", { known: true, countryOnly: true }),
    share("jobProfile", { known: true, countryOnly: true }),
  ],
  afterFlow: [
    headcount("roleFamily", { known: true }),
    share("industry", { known: true, limit: 10 }),
    headcount("industryClusters", { known: true }),
    share("skills", { countryOnly: true }),
    share("specialisation", { countryOnly: true }),
    share("diamond", { known: true, countryOnly: true }),
    share("learning", { known: true, limit: 10 }),
  ],
  risk: [
    share("tenure", { form: "columns", described: true }),
    share("timeAtLevel", { form: "columns", countryOnly: true }),
    share("fte", { form: "columns", countryOnly: true }),
    headcount("managerSpan", { form: "columns", metric: "span", countryOnly: true }),
    headcount("mobility", { metric: "people", limit: 8, described: true }),
    headcount("lifecycle", { countryOnly: true }),
    headcount("keyTalent", { metric: "people", limit: 8, noted: true }),
  ],
};

function LandscapePanel({
  panel,
  rows,
  sector,
  className,
}: {
  panel: PanelSpec;
  rows: LandscapePoint[];
  sector: BettyScope["sector"];
  className?: string;
}) {
  const t = useTranslations("betty.landscape");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  const labels = useTranslations("betty");
  const label = (row: LandscapePoint) => {
    switch (row.displayCopy) {
      case "mobilityOnGcp":
        return tSourceCopy("landscape.mobilityOnGcp");
      case "mobilityOffGcp":
        return tSourceCopy("landscape.mobilityOffGcp");
      case "programme":
        return tSourceCopy("landscape.programme", { value: row.displayValue ?? "" });
    }
    if (panel.key === "industryClusters")
      return industryClusterLabel(row.label, {
        hps: labels("sectors.hps"),
        mnc: labels("sectors.mnc"),
        big: labels("sectors.big"),
      });
    if (panel.key === "workforce" && /^(employee|contingent)$/i.test(row.label))
      return t(`worker.${row.label.toLowerCase()}`);
    return row.label;
  };
  const value = (row: LandscapePoint) =>
    row.count === null || row.withheld ? null : panel.unit === "percent" ? row.percent : row.count;
  const item = (row: LandscapePoint): ChartItem => ({
    label: label(row),
    value: value(row),
    text: t(row.withheld || panel.unit === "percent" ? "hidden" : "suppressed"),
  });
  const { ranked, unknownTotal } = panel.known
    ? splitUnknownCategories(rows, value)
    : { ranked: rows, unknownTotal: 0 };
  const title = t(`panels.${panel.key}`);
  const metricLabel = t(`metric.${panel.metric}`);
  const items = ranked.map(item);
  const notes = [
    unknownTotal === null
      ? t("unknown.withheld")
      : unknownTotal > 0
        ? t(`unknown.${panel.key}`, { total: unitFormat(panel.unit)(unknownTotal) })
        : null,
    panel.noted ? t(`notes.${panel.key}`) : null,
    panel.countryOnly && sector !== "all" ? t("countryDiagnostics") : null,
  ].filter(Boolean);
  return (
    <Panel
      title={title}
      description={panel.described ? t(`descriptions.${panel.key}`) : undefined}
      className={className}
    >
      {panel.form === "donut" ? (
        <ShareDonut title={title} rows={items} />
      ) : panel.form === "ranked" ? (
        <RankedBars
          title={title}
          rows={items}
          unit={panel.unit}
          metricLabel={metricLabel}
          limit={panel.limit}
          max={panel.unit === "percent" ? 100 : undefined}
        />
      ) : (
        <AxisBars
          title={title}
          categories={items.map((row) => row.label)}
          series={[{ name: metricLabel, values: items.map((row) => row.value) }]}
          texts={items.map((row) => (row.value === null ? row.text : undefined))}
          unit={panel.unit}
          columns={panel.form === "columns"}
          metricLabel={metricLabel}
        />
      )}
      {notes.map((note) => (
        <p key={note} className="mt-3 text-xs tracking-[0.15px] text-[var(--betty-text-muted)]">
          {note}
        </p>
      ))}
    </Panel>
  );
}

/** Panels with rows, in pairs; an odd last one takes the full row. */
function pairs(slots: readonly (null | ((className: string | undefined) => ReactNode))[]) {
  const ready = slots.filter((slot) => typeof slot === "function");
  return ready.map((slot, index) =>
    slot(ready.length % 2 === 1 && index === ready.length - 1 ? WIDE : undefined),
  );
}

function hasLandscapeRows(data: LandscapeData) {
  return (
    Object.values(data.panels).some((rows) => rows.length > 0) ||
    Boolean(data.matrix?.length) ||
    data.atp.length > 0 ||
    data.comparison.length > 0
  );
}

export function BettyLandscape() {
  const t = useTranslations("betty.landscape");
  const labels = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const urlTab = search.get("tab");
  const query = useBettyLandscape(scope);
  // Supplementary reads fail soft only when their tables are not imported
  // yet (the fetchers return [] for a missing table and throw for anything
  // else): a failed read renders the load-error state, and the panels render
  // from the composition rows instead.
  const rollupsQuery = useBettyLandscapeRollups(scope);
  const snapshotsQuery = useBettyLandscapeSnapshots(scope);
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const candidate = selectedTab ?? urlTab;
  const activeTab = TABS.find((tab) => tab === candidate) ?? "shape";
  function setActiveTab(tab: LandscapeTab) {
    setSelectedTab(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  const country = labels(BETTY_COUNTRIES.find((entry) => entry.code === scope.country)!.labelKey);
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError || !query.data)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>
    );
  const base = query.data;
  if (!hasLandscapeRows(base))
    return (
      <div className="betty-panel">
        <BettyState kind="empty" title={t("countryUnavailable", { country })}>
          {t("countryUnavailableNote")}
        </BettyState>
      </div>
    );
  // Live mix rollups cross-check the composition rows for sector "all". The
  // attach is a copy: the query-cached data is never mutated during render.
  const data = rollupsQuery.data
    ? attachLandscapeMixRollups(
        { ...base, panels: { ...base.panels } },
        buildLandscapeMixPoints(rollupsQuery.data, {
          hps: labels("sectors.hps"),
          mnc: labels("sectors.mnc"),
          big: labels("sectors.big"),
        }),
      )
    : base;
  const slot = (panel: PanelSpec) => {
    const rows = data.panels[panel.key];
    if (!rows?.length) return null;
    return function render(className: string | undefined) {
      if (panel.key === "lifecycle")
        return <LandscapeLifecycle key={panel.key} rows={rows} className={className} />;
      return (
        <LandscapePanel
          key={panel.key}
          panel={panel}
          rows={rows}
          sector={scope.sector}
          className={className}
        />
      );
    };
  };
  const mdRatio = data.panels.mdRatio;
  const supOrg = data.panels.supOrg ?? [];
  return (
    <section className="grid min-w-0 gap-4" aria-labelledby="betty-landscape-title">
      <LandscapeHero
        data={data}
        tab={activeTab}
        country={country}
        tabs={
          <BettyTabs
            label={t("sections")}
            tabs={TABS.map((id) => ({ id, label: t(`tabs.${id}`) }))}
            value={activeTab}
            onChange={setActiveTab}
          />
        }
      />
      <div
        role="tabpanel"
        aria-label={t(`tabs.${activeTab}`)}
        className="grid min-w-0 gap-4 md:grid-cols-2"
      >
        {activeTab === "shape" ? (
          <>
            {pairs([
              slot(PANELS.partner),
              mdRatio?.length
                ? (className) => (
                    <LandscapeMdRatio key="mdRatio" rows={mdRatio} className={className} />
                  )
                : null,
            ])}
            {data.roleDemand.length > 0 && <LandscapeRoleDemand rows={data.roleDemand} />}
            {pairs(PANELS.pyramids.map(slot))}
            {data.atp.length > 0 && <LandscapeAtp rows={data.atp} />}
            {data.comparison.length > 0 && (
              <LandscapePyramidOverlay
                comparison={data.comparison}
                mapped={buildMappedRoleFamilies(data.mappedRoleFamilies, snapshotsQuery.data ?? [])}
                snapshotsError={snapshotsQuery.isError}
              />
            )}
            {supOrg.length > 0 && (
              <Panel
                title={t("panels.supOrg")}
                description={
                  data.supOrgLevel
                    ? t("supOrg.oneLevel", {
                        count: supOrg.length,
                        level: data.supOrgLevel.toLowerCase(),
                      })
                    : t("supOrg.levels")
                }
                className={WIDE}
              >
                <RankedBars
                  title={t("panels.supOrg")}
                  rows={supOrg.map((row) => ({
                    label: row.label,
                    value: row.withheld ? null : row.count,
                    text: t(row.withheld ? "hidden" : "suppressed"),
                  }))}
                  unit="count"
                  metricLabel={t("metric.headcount")}
                  limit={10}
                />
              </Panel>
            )}
            <LandscapeMatrix key={`${scope.country}-${scope.sector}`} cells={data.matrix ?? []} />
          </>
        ) : null}
        {activeTab === "organization" ? (
          <>
            {rollupsQuery.isError && (
              <p role="alert" className={`betty-panel ${WIDE}`}>
                {t("loadError")}
              </p>
            )}
            {pairs(PANELS.beforeFlow.map(slot))}
            <LandscapeStructure structure={data.structure} />
            {pairs(PANELS.afterFlow.map(slot))}
            <LandscapeDecisionField scope={scope} />
            {data.contractor && (
              <LandscapeContractorPanel data={data.contractor} country={country} />
            )}
            {data.content.length > 0 && <LandscapeContent rows={data.content} country={country} />}
          </>
        ) : null}
        {activeTab === "risk" ? pairs(PANELS.risk.map(slot)) : null}
      </div>
    </section>
  );
}
