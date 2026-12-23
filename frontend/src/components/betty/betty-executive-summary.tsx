"use client";

import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { useBettyLandscape } from "@/hooks/use-betty-landscape";
import { useBettyMarket } from "@/hooks/use-betty-market";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import {
  employerRating,
  readinessOutcome,
  sectorPressure,
  talentWon,
} from "@/lib/betty/executive-summary";
import type { LandscapePoint } from "@/lib/betty/landscape";
import { isUnknownCategory } from "@/lib/betty/landscape-supplements";
import { bettyModulePath } from "@/lib/betty/modules";
import { isMissingBettyTable } from "@/lib/betty/native-aggregate";
import type { BettyScope } from "@/lib/betty/scope";
import { Link } from "@/lib/locale-navigation";

import { AxisBars, RankedBars } from "./betty-exec-charts";
import {
  BettyHero,
  BettyHeroSkeleton,
  CompactState,
  Panel,
  SectionBand,
  type BettyCategory,
} from "./betty-exec-parts";
import { BettyPageSkeleton, BettyState } from "./betty-state";

const CATEGORIES = ["brand", "cost", "attrition", "skills"] as const;
const LINK =
  "inline-flex w-fit items-center text-[13px] leading-[18px] font-semibold text-[var(--betty-accent-700)] dark:text-[var(--betty-accent-300)] pointer-coarse:min-h-11";
const NOTE = "text-xs text-[var(--betty-text-muted)]";
const STACK = "grid min-w-0 content-start gap-4";
const CATEGORY = "var(--category)";
const RATING_SCALE = 5;
const STAT_COLUMNS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3"];

const count = new Intl.NumberFormat("en-US");
type SummaryQuery = Pick<
  UseQueryResult<unknown, Error>,
  "data" | "error" | "isError" | "isPending" | "refetch"
>;
/** A table that is not imported yet is missing evidence, not a failed read. */
const hasFailed = (query: SummaryQuery) =>
  query.isError && !query.data && !isMissingBettyTable(query.error);
const visible = (row: LandscapePoint) => (row.count === null || row.withheld ? null : row.count);

function Figure({ value, children }: { value: string; children: ReactNode }) {
  return (
    <p className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
      <strong className="text-2xl font-semibold text-[var(--betty-text)] tabular-nums">
        {value}
      </strong>
      {children}
    </p>
  );
}

function MiniBar({ value }: { value: number }) {
  return (
    <div
      aria-hidden="true"
      className="h-2 overflow-hidden rounded-[6px] bg-[var(--betty-chart-track)]"
    >
      <span
        className="block h-full rounded-[inherit] bg-[var(--category)]"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

/** Centred bars, one per level: the shape only, as the panel below prints every figure. */
function MiniPyramid({ values }: { values: readonly number[] }) {
  const max = Math.max(...values);
  return (
    <div aria-hidden="true" className="grid gap-[3px]">
      {values.map((value, index) => (
        <span
          key={index}
          className="mx-auto h-1.5 bg-[var(--category)]"
          style={{ width: `${(value / max) * 100}%` }}
        />
      ))}
    </div>
  );
}

function OverviewCard({
  id,
  chip,
  stats,
  children,
}: {
  id: BettyCategory;
  chip?: string;
  stats: readonly { label: string; value?: string }[];
  children?: ReactNode;
}) {
  const t = useTranslations("betty.executive.summary");
  return (
    <Panel
      category={id}
      title={
        <span className="inline-flex items-center gap-2 text-[var(--category-text)]">
          <span aria-hidden="true" className="size-2 shrink-0 bg-[var(--category)]" />
          {t(`categories.${id}`)}
        </span>
      }
      action={chip ? <span className="betty-chip">{chip}</span> : undefined}
    >
      <div className="grid gap-3">
        <dl className={`grid gap-x-3 gap-y-2 ${STAT_COLUMNS[stats.length] ?? ""}`}>
          {stats.map((stat) => (
            <div key={stat.label} className="flex min-w-0 flex-col-reverse justify-end">
              <dt className={NOTE}>{stat.label}</dt>
              <dd
                className={`text-xl font-semibold tabular-nums ${stat.value ? "" : "text-[var(--betty-text-muted)]"}`}
              >
                {stat.value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
        {children}
        <a href={`#betty-exec-${id}`} className={LINK}>
          {t("viewDetail")}
          <span className="sr-only">{`: ${t(`categories.${id}`)}`}</span>
        </a>
      </div>
    </Panel>
  );
}

function Slide({
  id,
  chip,
  grid = "md:grid-cols-2 xl:grid-cols-3",
  children,
}: {
  id: BettyCategory;
  chip?: string;
  grid?: string;
  children: ReactNode;
}) {
  const t = useTranslations("betty.executive.summary");
  const index = CATEGORIES.indexOf(id) + 1;
  const title = t(`categories.${id}`);
  return (
    <section
      id={`betty-exec-${id}`}
      aria-label={title}
      data-category={id}
      className="grid min-w-0 scroll-mt-4 gap-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="inline-grid size-7 shrink-0 place-items-center rounded-[8px] bg-[var(--category-soft)] text-[13px] font-semibold text-[var(--category-text)] tabular-nums"
        >
          {index}
        </span>
        <div className="min-w-0 flex-1">
          <SectionBand label={title} prefix={t("sectionPrefix", { index })} />
        </div>
      </div>
      <div className="flex items-center gap-2 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
        {chip ? <span className="betty-chip shrink-0">{chip}</span> : null}
        {t(`tags.${id}`)}
      </div>
      <div className={`grid min-w-0 items-start gap-4 ${grid}`}>{children}</div>
    </section>
  );
}

/** The aggregates behind the summary, and what they give evidence for. */
function useExecutiveSummary(scope: BettyScope) {
  const t = useTranslations("betty.executive.summary");
  // Market and readiness have no sector split, so the whole summary keeps the country scope.
  const countryScope: BettyScope = { country: scope.country, sector: "all" };
  const landscape = useBettyLandscape(countryScope);
  const market = useBettyMarket("market", countryScope);
  const readiness = useBettyReadiness(countryScope);
  const queries: SummaryQuery[] = [landscape, market, readiness];
  const failed = queries.filter(hasFailed);
  const career = landscape.data?.panels.career ?? [];
  const pyramid = career.flatMap((row) => visible(row) ?? []);
  const mdRatio = (landscape.data?.panels.mdRatio ?? [])
    .filter((row) => !isUnknownCategory(row.label))
    .map((row) => ({
      label: row.label,
      value: visible(row) === null ? null : (row.value ?? null),
      text: t("hidden"),
    }));
  const rating = employerRating(market.data);
  const won = talentWon(market.data);
  const outcome = readinessOutcome(readiness.data);
  const evidence: Record<BettyCategory, boolean> = {
    brand: rating !== null || won.rows.length > 0,
    cost: pyramid.length > 0 || mdRatio.some((row) => row.value !== null),
    attrition: false,
    skills: outcome.average !== null,
  };
  return {
    landscape,
    market,
    readiness,
    pending: queries.some((query) => query.isPending),
    failed,
    allFailed: failed.length === queries.length,
    career,
    pyramid,
    mdRatio,
    rating,
    won,
    outcome,
    evidence,
  };
}

/** The heading of the summary, over the tab strip. */
export function BettySummaryHero({ scope }: { scope: BettyScope }) {
  const t = useTranslations("betty.executive.summary");
  const labels = useTranslations("betty");
  const { pending, failed, allFailed, career, pyramid, evidence } = useExecutiveSummary(scope);
  if (pending) return <BettyHeroSkeleton />;
  if (allFailed) return null;
  const country = labels(`countries.${scope.country}`);
  const people =
    career.length && career.every((row) => visible(row) !== null && !row.pooled)
      ? pyramid.reduce((sum, value) => sum + value, 0)
      : null;
  const total = Object.values(evidence).filter(Boolean).length;
  return (
    <BettyHero
      id="betty-exec-title"
      title={failed.length ? t("titlePartial", { country }) : t("title", { country, count: total })}
      copy={t(total ? "copy" : "copyNone", { country })}
      aside={
        <span className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
          {people === null ? country : t("people", { country, count: people })}
        </span>
      }
      oneLine
    />
  );
}

/**
 * Executive Summary, laid out as betty-next's `m1-rag-heatmap.tsx`: four categories, then one
 * section for each. It reads the aggregates that Landscape, Market and Readiness already load.
 * Measures with no aggregate keep their slot and say "Not available"; nothing here is rated.
 */
export function BettyExecutiveSummary({ scope }: { scope: BettyScope }) {
  const t = useTranslations("betty.executive.summary");
  const labels = useTranslations("betty");
  const summary = useExecutiveSummary(scope);
  const country = labels(`countries.${scope.country}`);

  if (summary.pending) return <BettyPageSkeleton label={labels("loading")} header={false} />;

  const { landscape, market, readiness, failed, allFailed } = summary;
  const loadError = failed.length ? (
    <div className="betty-panel">
      <BettyState
        kind="error"
        title={labels(allFailed ? "loadError" : "executive.summary.partial")}
        onRetry={() => failed.forEach((query) => void query.refetch())}
      />
    </div>
  ) : null;
  if (allFailed) return loadError;

  const missing = t("missing");
  const unavailable = t("notAvailable");
  const { career, pyramid, mdRatio, rating, won, outcome, evidence } = summary;
  const pressure = sectorPressure(market.data);
  const source: Partial<Record<BettyCategory, SummaryQuery>> = {
    brand: market,
    cost: landscape,
    skills: readiness,
  };
  const chip = (id: BettyCategory) => {
    if (evidence[id]) return undefined;
    const query = source[id];
    if (query && hasFailed(query)) return t("notLoaded");
    if (id === "skills" && outcome.withheld) return t("hidden");
    return id === "skills" && outcome.notMeasured.length ? t("notMeasured") : unavailable;
  };
  const coverage = outcome.average === null ? undefined : `${outcome.average}%`;
  const sectorName = (sector: string) => {
    if (/^h&ps$/i.test(sector)) return t("sectors.hps");
    if (/^mnc$/i.test(sector)) return t("sectors.mnc");
    return /^(big|banking-insurance-glc)$/i.test(sector) ? t("sectors.big") : sector;
  };

  return (
    <section className="grid min-w-0 gap-4" aria-label={labels("shell.nav.exec")}>
      {scope.sector === "all" ? null : (
        <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
          {t("countryScope")}
        </p>
      )}
      {loadError}
      <div className="mt-2 grid min-w-0 gap-6">
        <section className="@container grid min-w-0 gap-3" aria-label={t("overview")}>
          <SectionBand label={t("overview")} />
          <div className="grid min-w-0 gap-4 @xl:grid-cols-2 @5xl:grid-cols-4">
            <OverviewCard
              id="brand"
              chip={chip("brand")}
              stats={[{ label: t("stats.offer") }, { label: t("stats.campus") }]}
            />
            <OverviewCard
              id="cost"
              chip={chip("cost")}
              stats={[{ label: t("measures.costPerHire") }]}
            >
              {pyramid.length ? (
                <>
                  <MiniPyramid values={pyramid} />
                  <p className={NOTE}>{t("pyramidNote")}</p>
                </>
              ) : null}
            </OverviewCard>
            <OverviewCard
              id="attrition"
              chip={chip("attrition")}
              stats={[
                { label: t("stats.voluntary") },
                { label: t("stats.involuntary") },
                { label: t("stats.keyTalent") },
              ]}
            />
            <OverviewCard
              id="skills"
              chip={chip("skills")}
              stats={[{ label: t("stats.coverage"), value: coverage }]}
            >
              {outcome.average === null ? null : <MiniBar value={outcome.average} />}
            </OverviewCard>
          </div>
        </section>

        <Slide id="brand" chip={chip("brand")}>
          <div className={STACK}>
            <CompactState title={t("measures.offer")}>{missing}</CompactState>
            <CompactState title={t("measures.campus")}>{missing}</CompactState>
          </div>
          {rating ? (
            <Panel title={t("evp.title")}>
              <Figure
                value={
                  rating.overall === null ? "—" : `${rating.overall.toFixed(1)} / ${RATING_SCALE}`
                }
              >
                {rating.reviews === null
                  ? t("evp.caption")
                  : t("evp.captionReviews", { count: rating.reviews })}
              </Figure>
              {rating.dimensions.length ? (
                <RankedBars
                  title={t("evp.dimensions")}
                  unit="count"
                  metricLabel={t(rating.overall === null ? "evp.scale" : "evp.scaleReference")}
                  max={RATING_SCALE}
                  color={CATEGORY}
                  reference={rating.overall ?? undefined}
                  rows={rating.dimensions.map((row) => ({
                    label: t(`evp.labels.${row.key}`),
                    value: row.value,
                    figure: row.value.toFixed(1),
                  }))}
                />
              ) : null}
            </Panel>
          ) : null}
          {won.rows.length ? (
            <Panel title={t("won.title")}>
              <Figure value={count.format(won.rows.reduce((sum, row) => sum + row.count, 0))}>
                {t("won.caption")}
              </Figure>
              <RankedBars
                title={t("won.title")}
                unit="count"
                metricLabel={t("won.metric")}
                highlight={won.rows.length > 1 ? won.rows[0]!.name : undefined}
                rows={won.rows.map((row) => ({ label: row.name, value: row.count }))}
              />
              {won.withheld ? <p className={`mt-3 ${NOTE}`}>{t("won.withheld")}</p> : null}
            </Panel>
          ) : null}
        </Slide>

        <Slide id="cost" chip={chip("cost")} grid="lg:grid-cols-2">
          <div className={STACK}>
            <CompactState title={t("measures.costPerHire")}>{missing}</CompactState>
            {career.length ? (
              <Panel title={t("pyramid", { country })}>
                <AxisBars
                  title={t("pyramid", { country })}
                  unit="count"
                  metricLabel={t("headcount")}
                  categories={career.map((row) => row.label)}
                  series={[{ name: t("headcount"), values: career.map(visible), color: CATEGORY }]}
                  texts={career.map((row) => (visible(row) === null ? t("hidden") : undefined))}
                />
              </Panel>
            ) : null}
          </div>
          {mdRatio.length ? (
            <Panel title={t("mdRatio.title")}>
              <RankedBars
                title={t("mdRatio.title")}
                unit="ratio"
                metricLabel={t("mdRatio.metric")}
                color={CATEGORY}
                rows={mdRatio}
              />
            </Panel>
          ) : null}
        </Slide>

        <Slide id="attrition" chip={chip("attrition")}>
          <div className={STACK}>
            <CompactState title={t("measures.voluntary")}>{missing}</CompactState>
            <CompactState title={t("measures.keyTalentAttrition")}>{missing}</CompactState>
            <CompactState title={t("measures.keyTalentRetention")}>{missing}</CompactState>
          </div>
        </Slide>

        <Slide id="skills" chip={chip("skills")}>
          {coverage && outcome.average !== null ? (
            <Panel title={t("readiness.title")}>
              <div className="grid gap-3">
                <strong className="text-2xl font-semibold tabular-nums">{coverage}</strong>
                <MiniBar value={outcome.average} />
                <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                  {t("readiness.detail", { capability: outcome.lowest ?? "" })}
                </p>
                <Link
                  href={`${bettyModulePath("readiness")}?country=${scope.country}`}
                  className={LINK}
                >
                  {t("readiness.open")}
                </Link>
              </div>
            </Panel>
          ) : null}
        </Slide>
      </div>

      <div data-category="skills" className="grid min-w-0 gap-4">
        {pressure.length ? (
          <Panel title={t("pressure.title")} description={t("pressure.note")}>
            <RankedBars
              title={t("pressure.title")}
              unit="count"
              metricLabel={t("pressure.metric")}
              color={CATEGORY}
              limit={5}
              rows={pressure.map((row) => ({
                label: sectorName(row.sector),
                value: row.count,
                text: t("hidden"),
              }))}
            />
          </Panel>
        ) : null}
        {outcome.measured.length || outcome.notMeasured.length ? (
          <Panel title={t("outcome.title")} description={t("outcome.note")}>
            <div className="grid min-w-0 gap-5">
              {outcome.measured.length ? (
                <AxisBars
                  title={t("outcome.title")}
                  unit="percent"
                  metricLabel={t("outcome.current")}
                  categories={outcome.measured.map((row) => row.label)}
                  series={[
                    {
                      name: t("outcome.current"),
                      values: outcome.measured.map((row) => row.current),
                      color: CATEGORY,
                    },
                    {
                      name: t("outcome.target"),
                      values: outcome.measured.map((row) => row.target),
                      reference: true,
                    },
                  ]}
                />
              ) : null}
              {outcome.notMeasured.length ? (
                <div className="grid min-w-0 gap-2">
                  <h3 className="text-[13px] leading-[18px] font-semibold">{t("notMeasured")}</h3>
                  <ul className="grid gap-2 text-[13px] leading-[18px]">
                    {outcome.notMeasured.map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {outcome.withheld ? (
                <p className={NOTE}>{t("outcome.withheld", { count: outcome.withheld })}</p>
              ) : null}
            </div>
          </Panel>
        ) : null}
      </div>
      <CompactState title={t("strategy.title", { country })}>
        {t("strategy.body", { country })}
      </CompactState>
    </section>
  );
}
