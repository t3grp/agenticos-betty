"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useBettyLandscape } from "@/hooks/use-betty-landscape";
import type { LandscapePoint } from "@/lib/betty/landscape";
import { BETTY_COUNTRIES, BETTY_SECTORS, parseBettyScope } from "@/lib/betty/scope";

import { LandscapeMatrix, LandscapeStructure } from "./betty-landscape-charts";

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
    { key: "skills", unit: "percent", optional: true },
    { key: "specialisation", unit: "percent", optional: true },
    { key: "diamond", unit: "percent" },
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

function LandscapePanel({ panel, rows }: { panel: Panel; rows: LandscapePoint[] }) {
  const t = useTranslations("betty.landscape");
  const value = (row: LandscapePoint) =>
    row.count === null ? null : panel.unit === "percent" ? row.percent : row.count;
  const display = (row: LandscapePoint) => {
    const numeric = value(row);
    return numeric === null
      ? t(panel.unit === "count" ? "suppressed" : "hidden")
      : panel.unit === "percent"
        ? `${percentages.format(numeric)}%`
        : panel.unit === "ratio"
          ? `1 : ${decimals.format(numeric)}`
          : counts.format(numeric);
  };
  const ranked = rows.filter(
    (row) => !/^(unknown|unclassified|not (available|specified|set)|n\/a)$/i.test(row.label.trim()),
  );
  const unknown = rows.filter((row) => !ranked.includes(row));
  const maximum =
    panel.unit === "percent"
      ? 100
      : Math.max(1, ...ranked.flatMap((row) => (value(row) === null ? [] : [value(row)!])));
  return (
    <article className={CARD}>
      <h2 className="mb-4 font-semibold">{t(`panels.${panel.key}`)}</h2>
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
                  <span>{row.label}</span>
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
            categories: unknown.map((row) => `${row.label}: ${display(row)}`).join(", "),
          })}
        </p>
      )}
    </article>
  );
}

export function BettyLandscape() {
  const t = useTranslations("betty.landscape");
  const labels = useTranslations("betty");
  const scope = parseBettyScope(useSearchParams());
  const query = useBettyLandscape(scope);
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>("shape");
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError || !query.data) return <p role="alert">{t("loadError")}</p>;
  const data = query.data;
  const panels = PANELS[activeTab];
  const available = panels.flatMap((panel) => {
    const rows = data.panels[panel.key];
    return panel.key !== "matrix" && rows?.length ? [{ panel, rows }] : [];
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
      <header className="grid gap-2">
        <h1 id="betty-landscape-title" className="text-2xl font-semibold tracking-tight">
          {t("title")}
        </h1>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {t("scope", { country: labels(country.labelKey), sector: labels(sector.labelKey) })}
        </p>
      </header>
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
        {available.map(({ panel, rows }) => (
          <LandscapePanel key={panel.key} panel={panel} rows={rows} />
        ))}
        {activeTab === "shape" && (
          <LandscapeMatrix key={`${scope.country}-${scope.sector}`} cells={data.matrix ?? []} />
        )}
        {activeTab === "shape" && (
          <article className={`${CARD} md:col-span-2`}>
            <h2 className="font-semibold">{t("ageGender")}</h2>
            <p className="mt-2 text-sm text-[var(--betty-text-muted)]">{t("ageGenderPlanned")}</p>
          </article>
        )}
        {activeTab === "organization" && <LandscapeStructure structure={data.structure} />}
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
