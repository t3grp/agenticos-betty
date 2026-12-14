"use client";

import { Fragment, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useBettyLandscape } from "@/hooks/use-betty-landscape";
import { useBettyLandscapeRollups } from "@/hooks/use-betty-landscape-rollups";
import { useBettyLandscapeSnapshots } from "@/hooks/use-betty-landscape-overlays";
import { attachLandscapeMixRollups, type LandscapePoint } from "@/lib/betty/landscape";
import { buildLandscapeMixPoints } from "@/lib/betty/landscape-tables";
import { buildDiamondOverlay, buildMappedRoleFamilies } from "@/lib/betty/landscape-supplements";
import { BETTY_COUNTRIES, BETTY_SECTORS, parseBettyScope } from "@/lib/betty/scope";

import {
  LandscapeHero,
  LandscapeMdRatio,
  LandscapeRoleDemand,
  LandscapeContractorPanel,
  LandscapeContent,
  LandscapeSupplement,
} from "./betty-landscape-extra";

import {
  LandscapeDiamondOverlay,
  LandscapeMatrix,
  LandscapeStructure,
} from "./betty-landscape-charts";

type Unit = "count" | "percent" | "ratio";
type Panel = { key: string; unit: Unit; optional?: boolean };
const TABS = ["shape", "organization", "risk"] as const;
const PANELS: Record<(typeof TABS)[number], Panel[]> = {
  shape: [
    { key: "partner", unit: "percent" },
    { key: "mdRatio", unit: "ratio" },
    { key: "matrix", unit: "count" },
    { key: "roleDemand", unit: "count" },
    { key: "career", unit: "count" },
    { key: "management", unit: "percent" },
    { key: "supOrg", unit: "count" },
  ],
  organization: [
    { key: "workforce", unit: "percent" },
    { key: "employeeType", unit: "percent" },
    { key: "jobFamily", unit: "percent" },
    { key: "jobProfile", unit: "percent" },
    { key: "roleFamily", unit: "count" },
    { key: "industry", unit: "percent" },
    { key: "industryClusters", unit: "count" },
    { key: "serviceLine", unit: "count", optional: true },
    { key: "workerType", unit: "count", optional: true },
    { key: "skills", unit: "percent", optional: true },
    { key: "specialisation", unit: "percent", optional: true },
    { key: "learning", unit: "percent", optional: true },
  ],
  risk: [
    { key: "tenure", unit: "percent" },
    { key: "timeAtLevel", unit: "percent" },
    { key: "fte", unit: "percent" },
    { key: "managerSpan", unit: "count" },
    { key: "mobility", unit: "count" },
    { key: "lifecycle", unit: "count" },
    { key: "keyTalent", unit: "count" },
  ],
};
const CARD = "min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5";
const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const percentages = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function LandscapePanel({
  panel,
  rows,
  countryOnly = false,
}: {
  panel: Panel;
  rows: LandscapePoint[];
  countryOnly?: boolean;
}) {
  const t = useTranslations("betty.landscape");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  const label = (row: LandscapePoint) => {
    switch (row.displayCopy) {
      case "mobilityOnGcp":
        return tSourceCopy("landscape.mobilityOnGcp");
      case "mobilityOffGcp":
        return tSourceCopy("landscape.mobilityOffGcp");
      case "programme":
        return tSourceCopy("landscape.programme", { value: row.displayValue ?? "" });
      default:
        return row.label;
    }
  };
  const value = (row: LandscapePoint) =>
    row.count === null || row.withheld
      ? null
      : panel.unit === "percent"
        ? row.percent
        : panel.unit === "ratio"
          ? (row.value ?? null)
          : row.count;
  const display = (row: LandscapePoint) => {
    const numeric = value(row);
    return numeric === null
      ? t(row.withheld || panel.unit !== "count" ? "hidden" : "suppressed")
      : panel.unit === "percent"
        ? `${percentages.format(numeric)}%`
        : panel.unit === "ratio"
          ? `1 : ${decimals.format(numeric)}`
          : counts.format(numeric);
  };
  const ranked = rows.filter(
    (row) =>
      !/^(unknown|unclassified|unmapped|not (available|specified|provided|set)|n\/a)$/i.test(
        row.label.trim(),
      ),
  );
  const unknown = rows.filter((row) => !ranked.includes(row));
  const maximum =
    panel.unit === "percent"
      ? 100
      : Math.max(1, ...ranked.flatMap((row) => (value(row) === null ? [] : [value(row)!])));
  return (
    <article className={CARD}>
      <h2 className="mb-4 font-semibold">{t(`panels.${panel.key}`)}</h2>
      {countryOnly && (
        <p className="mb-3 text-xs text-[var(--betty-text-muted)]">{t("countryDiagnostics")}</p>
      )}
      <table className="w-full text-sm">
        <caption className="sr-only">{t(`panels.${panel.key}`)}</caption>
        <thead className="text-xs text-[var(--betty-text-muted)]">
          <tr>
            <th scope="col" className="pb-3 text-left">
              {t("category")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t(panel.unit)}
            </th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((row, index) => {
            const numeric = value(row);
            return (
              <tr key={`${row.label}-${index}`} className="border-t border-[var(--betty-border)]">
                <th scope="row" className="w-3/4 py-3 pr-4 text-left font-normal">
                  <span>{label(row)}</span>
                  {numeric !== null && panel.unit !== "ratio" && (
                    <span
                      aria-hidden="true"
                      className="mt-2 block h-1 overflow-hidden rounded bg-[var(--betty-border)]"
                    >
                      <span
                        className="block h-full rounded bg-[var(--betty-series-1)]"
                        style={{
                          width: `${Math.max(0, Math.min(100, (numeric / maximum) * 100))}%`,
                        }}
                      />
                    </span>
                  )}
                </th>
                <td className="py-3 text-right align-top tabular-nums">{display(row)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {unknown.length > 0 && (
        <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
          {t("unknownCategories", {
            categories: unknown.map((row) => `${label(row)}: ${display(row)}`).join(", "),
          })}
        </p>
      )}
    </article>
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
  function setActiveTab(tab: (typeof TABS)[number]) {
    setSelectedTab(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError || !query.data) return <p role="alert">{t("loadError")}</p>;
  const base = query.data;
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
  const mapped = buildMappedRoleFamilies(data.mappedRoleFamilies, snapshotsQuery.data ?? []);
  const diamond = buildDiamondOverlay(data.panels.diamond ?? []);
  const panels = PANELS[activeTab];
  const available = panels.flatMap((panel) => {
    const rows = data.panels[panel.key];
    return !["matrix", "roleDemand"].includes(panel.key) && rows?.length ? [{ panel, rows }] : [];
  });
  const missing = panels.filter(
    (panel) => !panel.optional && panel.key !== "matrix" && !data.panels[panel.key]?.length,
  );
  const country = BETTY_COUNTRIES.find((entry) => entry.code === scope.country)!;
  const sector = BETTY_SECTORS.find((entry) => entry.value === scope.sector)!;
  return (
    <section
      className="grid gap-6 text-[var(--betty-text)]"
      aria-labelledby="betty-landscape-title"
    >
      <LandscapeHero data={data} tab={activeTab} country={labels(country.labelKey)} />
      <p className="text-sm text-[var(--betty-text-muted)]">
        {t("scope", { country: labels(country.labelKey), sector: labels(sector.labelKey) })}
      </p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {["people", "person_skills", "learning_enrolments", "job_postings"].map((key) => (
          <div key={key} className={CARD}>
            <dt className="text-xs text-[var(--betty-text-muted)]">{t(`metrics.${key}`)}</dt>
            <dd className="mt-2 text-2xl font-semibold tabular-nums">
              {data.metrics[key] == null
                ? t(Object.hasOwn(data.metrics, key) ? "suppressed" : "unavailable")
                : counts.format(data.metrics[key])}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2" aria-label={t("sections")}>
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === activeTab}
            aria-controls="betty-landscape-panel"
            onClick={() => setActiveTab(tab)}
            className={`rounded-lg border px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${tab === activeTab ? "border-[var(--betty-series-1)] bg-[var(--betty-series-1)] text-white" : "border-[var(--betty-border)] bg-[var(--betty-surface)]"}`}
          >
            {t(`tabs.${tab}`)}
          </button>
        ))}
      </div>
      <section
        id="betty-landscape-panel"
        aria-label={t(`tabs.${activeTab}`)}
        className="grid gap-4 md:grid-cols-2"
      >
        {activeTab === "shape"
          ? panels.map((panel) => {
              if (panel.key === "matrix")
                return (
                  <LandscapeMatrix
                    key={`${scope.country}-${scope.sector}`}
                    cells={data.matrix ?? []}
                  />
                );
              if (panel.key === "mdRatio")
                return data.panels.mdRatio?.length ? (
                  <LandscapeMdRatio key={panel.key} rows={data.panels.mdRatio} />
                ) : null;
              if (panel.key === "roleDemand")
                return data.roleDemand.length ? (
                  <LandscapeRoleDemand key={panel.key} rows={data.roleDemand} />
                ) : null;
              const rows = data.panels[panel.key];
              return rows?.length ? (
                <Fragment key={panel.key}>
                  {panel.key === "supOrg" && (
                    <LandscapeSupplement
                      data={data}
                      mapped={mapped}
                      snapshotsError={snapshotsQuery.isError}
                    />
                  )}
                  <LandscapePanel
                    panel={panel}
                    rows={rows}
                    countryOnly={[
                      "partner",
                      "management",
                      "jobFamily",
                      "jobProfile",
                      "fte",
                      "managerSpan",
                      "timeAtLevel",
                      "lifecycle",
                      "mdRatio",
                    ].includes(panel.key)}
                  />
                </Fragment>
              ) : null;
            })
          : available.map(({ panel, rows }) => (
              <Fragment key={panel.key}>
                {panel.key === "roleFamily" && <LandscapeStructure structure={data.structure} />}
                <LandscapePanel
                  panel={panel}
                  rows={rows}
                  countryOnly={[
                    "partner",
                    "management",
                    "jobFamily",
                    "jobProfile",
                    "fte",
                    "managerSpan",
                    "timeAtLevel",
                    "lifecycle",
                    "mdRatio",
                  ].includes(panel.key)}
                />
              </Fragment>
            ))}
        {activeTab === "organization" &&
          (diamond.rows.length > 0 || diamond.unknownTotal !== 0) && (
            <LandscapeDiamondOverlay rows={diamond.rows} unknownTotal={diamond.unknownTotal} />
          )}
        {activeTab === "organization" && rollupsQuery.isError && (
          <p role="alert" className={`${CARD} md:col-span-2`}>
            {t("loadError")}
          </p>
        )}
        {activeTab === "organization" && data.content.length > 0 && (
          <LandscapeContent rows={data.content} country={labels(country.labelKey)} />
        )}
        {activeTab === "organization" && data.contractor && (
          <LandscapeContractorPanel data={data.contractor} country={labels(country.labelKey)} />
        )}
        {activeTab === "shape" && (
          <article className={`${CARD} md:col-span-2`}>
            <h2 className="font-semibold">{t("ageGender")}</h2>
            <p className="mt-2 text-sm text-[var(--betty-text-muted)]">{t("ageGenderPlanned")}</p>
          </article>
        )}
        {activeTab === "organization" && !data.panels.roleFamily?.length && (
          <LandscapeStructure structure={data.structure} />
        )}
        {missing.length > 0 && (
          <article className={`${CARD} md:col-span-2`}>
            <h2 className="font-semibold">{t("unavailable")}</h2>
            <p className="mt-2 text-sm text-[var(--betty-text-muted)]">
              {t("missingPanels", {
                panels: missing.map((panel) => t(`panels.${panel.key}`)).join(", "),
              })}
            </p>
          </article>
        )}
      </section>
    </section>
  );
}
