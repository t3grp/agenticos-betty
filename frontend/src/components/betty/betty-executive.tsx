"use client";

import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BETTY_DATA_SOURCE } from "@/lib/betty/api";
import { useBettyBootstrap, useBettyExecutiveProfile } from "@/hooks/use-betty-dashboard";
import { useOrganizations } from "@/hooks/use-organizations";
import { formatBettyTimestamp } from "@/lib/betty/format";
import {
  BETTY_COUNTRIES,
  BETTY_SECTORS,
  parseBettyScope,
  type BettyScope,
} from "@/lib/betty/scope";
import type { BettyInsight } from "@/lib/betty/types";

import { BettyExecutiveAiFirst } from "./betty-executive-ai-first";
import { BettyExecutiveMaturity } from "./betty-executive-maturity";

type BarShapeProps = { x?: number; y?: number; width?: number; height?: number };

/** A bar whose fill comes from a Betty series token, so light and dark mode both work. */
function SeriesBar({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  series,
}: BarShapeProps & { series: 1 | 2 | 3 }) {
  if (width <= 0 || height <= 0) return null;
  const fill =
    series === 1
      ? "fill-[var(--betty-series-1)]"
      : series === 2
        ? "fill-[var(--betty-series-2)]"
        : "fill-[var(--betty-series-3)]";
  return <rect x={x} y={y} width={width} height={height} rx={4} className={fill} />;
}

const CONFIDENCE_ORDER = ["High", "Medium", "Low"];

function countByConfidence(insights: BettyInsight[]) {
  const counts = new Map<string, number>();
  for (const insight of insights)
    counts.set(insight.confidence, (counts.get(insight.confidence) ?? 0) + 1);
  const known = CONFIDENCE_ORDER.filter((level) => counts.has(level));
  const others = [...counts.keys()].filter((level) => !CONFIDENCE_ORDER.includes(level));
  return [...known, ...others].map((level) => ({ level, count: counts.get(level) ?? 0 }));
}

/** The Executive views, as betty-next's `ExecutiveView`: the route picks the default, `?tab=` overrides it. */
export type ExecTab = "summary" | "maturity" | "ai-first";

// i18n-exempt: source tab labels from executive-summary-preboardui.tsx.
const EXEC_TABS: readonly { id: ExecTab; label: string }[] = [
  { id: "summary", label: "Executive Summary" }, // i18n-exempt: source tab label; matches the shell nav key by design. gated-text-exempt: a plain tab label, no client data
  { id: "maturity", label: "AI Maturity" },
  { id: "ai-first", label: "AI First" },
];

function execTabFromSearch(value: string | null, initialTab: ExecTab): ExecTab {
  if (value === "maturity" || value === "ai-first" || value === "summary") return value;
  return initialTab;
}

function ExecTabs({ tab, scope }: { tab: ExecTab; scope: BettyScope }) {
  /* i18n-exempt: source tab-list label from executive-summary-preboardui.tsx. */
  return (
    <nav aria-label="Executive summary views" className="flex flex-wrap gap-2">
      {EXEC_TABS.map((entry) => (
        <a
          key={entry.id}
          href={`?country=${scope.country}&sector=${scope.sector}&tab=${entry.id}`}
          aria-current={tab === entry.id ? "page" : undefined}
          className={
            tab === entry.id
              ? "rounded-full bg-[var(--betty-accent-500)] px-3 py-1 text-xs font-medium text-white"
              : "rounded-full border border-[var(--betty-border)] px-3 py-1 text-xs font-medium text-[var(--betty-text)]"
          }
        >
          {/* i18n-exempt: source tab labels from executive-summary-preboardui.tsx. */}
          {entry.label}
        </a>
      ))}
    </nav>
  );
}

/** Betty Executive: scope reconciliation, confidence mix and strategic takeaways. */
export function BettyExecutive({ initialTab = "summary" }: { initialTab?: ExecTab }) {
  const t = useTranslations("betty");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const scope = parseBettyScope(searchParams);
  const tab = execTabFromSearch(searchParams.get("tab"), initialTab);
  const bootstrap = useBettyBootstrap(scope);
  const profile = useBettyExecutiveProfile();
  const { activeOrg } = useOrganizations();

  if (activeOrg?.is_personal) {
    return (
      <p role="alert" className="text-sm text-[var(--betty-text-muted)]">
        {t("access.personalWorkspace")}
      </p>
    );
  }

  // The maturity and AI-first views read the AI reference aggregate, not the bootstrap.
  // The aggregate has no sector split, so a sector scope is withheld, not shown as all sectors.
  if (tab === "maturity") {
    return (
      <section className="grid gap-6">
        <ExecTabs tab={tab} scope={scope} />
        {scope.sector === "all" ? (
          <BettyExecutiveMaturity country={scope.country} />
        ) : (
          <p role="status" className="text-sm text-[var(--betty-text-muted)]">
            {t("executive.scopeUnavailable")}
          </p>
        )}
      </section>
    );
  }
  if (tab === "ai-first") {
    return (
      <section className="grid gap-6">
        <ExecTabs tab={tab} scope={scope} />
        {scope.sector === "all" ? (
          <BettyExecutiveAiFirst country={scope.country} />
        ) : (
          <p role="status" className="text-sm text-[var(--betty-text-muted)]">
            {t("executive.scopeUnavailable")}
          </p>
        )}
      </section>
    );
  }

  if (bootstrap.isPending) {
    return (
      <p role="status" className="text-sm text-[var(--betty-text-muted)]">
        {t("loading")}
      </p>
    );
  }
  if (bootstrap.isError || !bootstrap.data) {
    return (
      <p role="alert" className="text-sm text-[var(--betty-text-muted)]">
        {t("loadError")}
      </p>
    );
  }

  const { data, meta } = bootstrap.data;
  const country = data.scope.countries.find((entry) => entry.countryCode === scope.country);
  const countryLabel =
    BETTY_COUNTRIES.find((entry) => entry.code === scope.country)?.labelKey ?? "";
  const sectorLabel = BETTY_SECTORS.find((entry) => entry.value === scope.sector)?.labelKey ?? "";
  const isVisible = (chartId: string) =>
    profile.data?.profile.layoutItems.find((item) => item.chartId === chartId)?.visible ?? true;
  const confidence = countByConfidence(data.insights);
  const numbers = new Intl.NumberFormat(locale);
  const generated = formatBettyTimestamp(locale, meta.generatedAt);

  const scopeRows = country
    ? [
        {
          name: t(countryLabel),
          inScope: country.scopedHeadcount,
          excluded: country.excludedHeadcount,
        },
      ]
    : [];

  return (
    <section aria-labelledby="betty-exec-title" className="grid gap-6">
      <ExecTabs tab={tab} scope={scope} />
      <header className="grid gap-1">
        <h1
          id="betty-exec-title"
          className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]"
        >
          {t("executive.title")}
        </h1>
        <p className="text-sm text-[var(--betty-text-muted)]">
          {/* Tables mode has no sector column, so the subtitle names only the country. */}
          {BETTY_DATA_SOURCE === "fixture"
            ? t("executive.subtitle", { country: t(countryLabel), sector: t(sectorLabel) })
            : t(countryLabel)}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: t("executive.kpi.source"), value: country?.sourceHeadcount },
          { label: t("executive.kpi.scoped"), value: country?.scopedHeadcount },
          { label: t("executive.kpi.excluded"), value: country?.excludedHeadcount },
          { label: t("executive.kpi.pending"), value: data.pendingReviewCount },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="grid gap-1 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
          >
            <dt className="text-xs text-[var(--betty-text-muted)]">{kpi.label}</dt>
            <dd className="text-2xl font-semibold text-[var(--betty-text)] tabular-nums">
              {kpi.value == null ? "–" : numbers.format(kpi.value)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 xl:grid-cols-2">
        {isVisible("m1-business-strategy") && (
          <article className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
            <h2 className="text-base font-semibold text-[var(--betty-text)]">
              {t("executive.scopeChart.title")}
            </h2>
            <p className="text-xs text-[var(--betty-text-muted)]">
              {t("executive.scopeChart.note")}
            </p>
            <div className="flex gap-4 text-xs text-[var(--betty-text-muted)]">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm bg-[var(--betty-series-1)]" />
                {t("executive.scopeChart.inScope")}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm bg-[var(--betty-series-2)]" />
                {t("executive.scopeChart.excluded")}
              </span>
            </div>
            <div role="img" aria-label={t("executive.scopeChart.aria")} className="h-24">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={scopeRows}
                  layout="vertical"
                  margin={{ top: 4, right: 16, bottom: 4, left: 16 }}
                >
                  <CartesianGrid horizontal={false} />
                  <XAxis type="number" hide domain={[0, country?.sourceHeadcount ?? 0]} />
                  <YAxis type="category" dataKey="name" hide />
                  <Tooltip cursor={false} />
                  <Bar
                    dataKey="inScope"
                    stackId="scope"
                    name={t("executive.scopeChart.inScope")}
                    shape={(props: BarShapeProps) => <SeriesBar {...props} series={1} />}
                  />
                  <Bar
                    dataKey="excluded"
                    stackId="scope"
                    name={t("executive.scopeChart.excluded")}
                    shape={(props: BarShapeProps) => <SeriesBar {...props} series={2} />}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>
        )}

        <article className="grid gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5">
          <h2 className="text-base font-semibold text-[var(--betty-text)]">
            {t("executive.confidenceChart.title")}
          </h2>
          <div role="img" aria-label={t("executive.confidenceChart.aria")} className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={confidence} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="level" tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} width={28} tickLine={false} axisLine={false} />
                <Tooltip cursor={false} />
                <Bar
                  dataKey="count"
                  name={t("executive.confidenceChart.title")}
                  shape={(props: BarShapeProps) => <SeriesBar {...props} series={3} />}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>

      {isVisible("m1-strategic-takeaways") && (
        <section aria-labelledby="betty-insights-title" className="grid gap-3">
          <h2
            id="betty-insights-title"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {t("executive.insights.title")}
          </h2>
          {data.insights.length === 0 ? (
            <p className="text-sm text-[var(--betty-text-muted)]">
              {t("executive.insights.empty")}
            </p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {data.insights.map((insight) => (
                <li
                  key={insight.headline}
                  className="grid content-start gap-2 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
                >
                  <h3 className="text-sm font-semibold text-[var(--betty-text)]">
                    {insight.headline}
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
                    <span className="font-medium text-[var(--betty-text)]">
                      {t("executive.insights.evidence")}:{" "}
                    </span>
                    {insight.evidenceSummary || insight.evidence}
                  </p>
                  <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
                    <span className="font-medium text-[var(--betty-text)]">
                      {t("executive.insights.recommendation")}:{" "}
                    </span>
                    {insight.recommendedAction || insight.recommendation}
                  </p>
                  <p className="flex flex-wrap gap-x-4 text-xs text-[var(--betty-text-muted)]">
                    <span>
                      {t("executive.insights.confidence")}: {insight.confidence}
                    </span>
                    <span>
                      {t("executive.insights.review")}: {insight.reviewState}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="text-xs text-[var(--betty-text-faint)]">
        {t("executive.footer", {
          source: data.dataSource.type === "fixture" ? t("source.fixture") : t("source.live"),
          time: generated,
        })}
      </p>
    </section>
  );
}
