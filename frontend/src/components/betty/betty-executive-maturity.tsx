"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowLeft, Check, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useBettyExecutiveAi } from "@/hooks/use-betty-executive-ai";
import {
  buildMaturityRubricNames,
  MATURITY_LEVEL_ORDER,
  type AiInsights,
  type AiInsightsColumn,
  type AiMaturityDimension,
  type MaturityPosture,
} from "@/lib/betty/executive-ai";
import { formatBettyTimestamp } from "@/lib/betty/format";
import type { BettyCountryCode } from "@/lib/betty/types";

import { BettyMetrics } from "./betty-charts";
import { RankedBars, type ChartItem } from "./betty-exec-charts";
import { BettyHero, KpiCards, Panel, type Kpi } from "./betty-exec-parts";
import { MaturityRadar } from "./betty-maturity-radar";
import { BettyPageSkeleton, BettyState } from "./betty-state";

const PURPLE = "var(--betty-chart-1)";
const PINK = "var(--betty-pink)";
/** The top of betty-next's dumbbell scale; a larger share stretches it. */
const DUMBBELL_MAX = 56;

const levelTone = (level: number) => (level <= 2 ? "risk" : level === 3 ? "watch" : "good");

function PostureCards({ posture }: { posture: MaturityPosture }) {
  const t = useTranslations("betty.executive.ai");
  const overallTag = t(`levels.${posture.overallTag}`);
  const group = (label: string, rows: AiMaturityDimension[]): Kpi[] =>
    rows.length
      ? [
          {
            label,
            value: t("maturity.atLevel", { count: rows.length, level: rows[0]!.level }),
            detail: rows.map((row) => t(`rubric.${row.key}.name`)).join(" · "),
          },
        ]
      : [];
  return (
    <KpiCards
      cards={[
        {
          label: t("maturity.overallPosture"),
          value: t("maturity.level", { level: posture.overall }),
          detail:
            posture.top === posture.bottom
              ? overallTag
              : t(posture.uneven ? "maturity.unevenRange" : "maturity.range", {
                  levelTag: overallTag,
                  bottom: posture.bottom,
                  top: posture.top,
                }),
        },
        ...group(t("maturity.strengths"), posture.strengths),
        ...group(t("maturity.watch"), posture.watch),
      ]}
    />
  );
}

/** Trend, confidence and the priority-gap flag. A dimension with no trend reads as unknown, never as steady. */
function useDimensionStatus() {
  const t = useTranslations("betty.executive.ai");
  return (row: AiMaturityDimension) =>
    [
      row.trend ? t(`trends.${row.trend}`) : t("trendUnknown"),
      row.confidence ? t("maturity.confidence", { level: row.confidence }) : null,
      row.priorityGap ? t("maturity.priorityGap") : null,
    ]
      .filter(Boolean)
      .join(" · ");
}

function InsightList({
  title,
  risk = false,
  items,
}: {
  title: string;
  risk?: boolean;
  items: readonly string[];
}) {
  const Icon = risk ? TriangleAlert : Check;
  const tone = risk ? "risk" : "good";
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          {title}
          <span className="betty-chip" data-tone={tone}>
            {items.length}
          </span>
        </span>
      }
    >
      <ul>
        {items.map((item) => (
          <li
            key={item}
            className="flex gap-3 border-b border-[var(--betty-border)] py-3 text-[13px] leading-[18px] font-semibold last:border-b-0"
          >
            <span
              aria-hidden="true"
              className="betty-chip mt-1 size-5 shrink-0 justify-center"
              style={{ padding: 0, borderRadius: 999 }}
              data-tone={tone}
            >
              <Icon size={12} />
            </span>
            {item}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function DumbbellPanel({ insights }: { insights: AiInsights }) {
  const t = useTranslations("betty.executive.ai");
  if (!insights.dumbbell.length) return null;
  const completions = insights.columns
    .find((column) => column.key === "literacy")
    ?.metrics.find((metric) => /^completions$/i.test(metric.label))?.value;
  return (
    <article className="betty-panel grid items-center gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(230px,0.9fr)]">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold">{t("maturity.insight")}</h2>
        <p className="mt-2 text-[var(--betty-text-muted)]">{t("valueUnavailable")}</p>
        {completions ? (
          <p className="mt-4 flex flex-wrap items-baseline gap-2 border-t border-[var(--betty-border)] pt-4 text-xs text-[var(--betty-text-muted)]">
            <strong className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
              {completions}
            </strong>
            {t("maturity.completions")}
          </p>
        ) : null}
      </div>
      <RankedBars
        title={t("maturity.dumbbell")}
        showTitle
        sort={false}
        unit="percent"
        metricLabel=""
        limit={insights.dumbbell.length}
        max={Math.max(DUMBBELL_MAX, ...insights.dumbbell.map((step) => step.pct ?? 0))}
        rows={insights.dumbbell.map((step) => ({
          label: [step.name, step.note || step.label].filter(Boolean).join(" · "),
          value: step.pct,
          text: t("valueUnavailable"),
          color: /^fluency$/i.test(step.name) ? PINK : PURPLE,
        }))}
      />
    </article>
  );
}

function DimensionCards({
  dimensions,
  returnRef,
  onOpen,
}: {
  dimensions: readonly AiMaturityDimension[];
  /** The dimension the reader came back from: its card takes the focus once. */
  returnRef: RefObject<string | null>;
  onOpen: (key: string) => void;
}) {
  const t = useTranslations("betty.executive.ai");
  const status = useDimensionStatus();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (returnRef.current === null) return;
    list.current?.querySelector<HTMLElement>(`[data-dimension="${returnRef.current}"]`)?.focus();
    returnRef.current = null;
  }, [returnRef]);
  return (
    <section className="grid min-w-0 gap-3" aria-labelledby="betty-maturity-dimensions">
      <div>
        <h2 id="betty-maturity-dimensions" className="text-base font-semibold">
          {t("maturity.dimensions")}
        </h2>
        <p className="mt-1 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
          {t("maturity.dimensionsNote")}
        </p>
      </div>
      <ul ref={list} className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {dimensions.map((row) => (
          <li key={row.key} className="flex min-w-0">
            <button
              type="button"
              data-dimension={row.key}
              onClick={() => onOpen(row.key)}
              className="betty-panel flex w-full cursor-pointer flex-col gap-2 text-left"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="text-base font-semibold">{t(`rubric.${row.key}.name`)}</span>
                <span className="betty-chip shrink-0" data-tone={levelTone(row.level)}>
                  {t("maturity.levelShort", { level: row.level })}
                </span>
              </span>
              {/* Two lines reserved, so a one-word wrap does not push a level below its neighbours'. */}
              <span className="min-h-8 text-xs text-[var(--betty-text-muted)]">
                {t(`rubric.${row.key}.sub`)}
              </span>
              <span className="text-[13px] leading-[18px] font-medium">
                {t("maturity.levelOf", { level: row.level, tag: t(`levels.${row.levelTag}`) })}
              </span>
              <span className="text-xs text-[var(--betty-text-muted)]">{status(row)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PROGRAMME_COLORS = {
  literacy: [PURPLE, "var(--betty-accent-700)", "var(--betty-accent-400)", "var(--betty-chart-2)"],
  fluency: [PINK, PURPLE, "var(--betty-accent-700)", PINK, "var(--betty-accent-400)"],
};

function ColumnDetail({
  column,
  insights,
  risk,
}: {
  column: AiInsightsColumn;
  insights: AiInsights;
  risk: boolean;
}) {
  const t = useTranslations("betty.executive.ai");
  const programmes =
    column.key === "literacy" || column.key === "fluency" ? insights[column.key] : [];
  const colors = PROGRAMME_COLORS[column.key === "fluency" ? "fluency" : "literacy"];
  const missing = t("valueUnavailable");
  const distribution: ChartItem[] = column.bars.map((bar) => ({
    label: bar.label,
    value: bar.value,
    text: missing,
    figure: bar.text,
  }));
  return (
    <>
      {column.metrics.length ? (
        <BettyMetrics items={column.metrics.map((metric) => ({ key: metric.label, ...metric }))} />
      ) : null}
      {programmes.length ? (
        <div className="px-4">
          <RankedBars
            title={column.listTitle}
            showTitle
            unit="count"
            metricLabel={t("maturity.programmeMetric")}
            limit={programmes.length}
            rows={programmes.map((row, index) => ({
              ...row,
              text: missing,
              color: colors[index % colors.length],
            }))}
          />
        </div>
      ) : column.list.length ? (
        <Panel title={column.listTitle}>
          <ul className="grid gap-2 text-xs text-[var(--betty-text-muted)]">
            {column.list.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {distribution.length ? (
        <div className="px-4">
          <RankedBars
            title={t("maturity.distribution", { title: column.title })}
            showTitle
            unit="percent"
            metricLabel=""
            limit={distribution.length}
            max={100}
            color={risk ? PINK : PURPLE}
            rows={distribution}
          />
        </div>
      ) : null}
    </>
  );
}

function DimensionDetail({
  row,
  position,
  total,
  insights,
  onBack,
}: {
  row: AiMaturityDimension;
  position: number;
  total: number;
  insights: AiInsights | null;
  onBack: () => void;
}) {
  const t = useTranslations("betty.executive.ai");
  const status = useDimensionStatus();
  const column = insights?.columns.find((entry) => entry.key === row.key);
  const tone = levelTone(row.level);
  // The card that opened this view is gone, so the focus moves to the way back.
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <div className="grid min-w-0 gap-6">
      <button
        ref={back}
        type="button"
        className="betty-header-control w-fit gap-1.5 px-3"
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" size={16} />
        {t("maturity.back", { count: total })}
      </button>
      <article className="betty-panel flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="text-xl font-semibold">{t(`rubric.${row.key}.name`)}</h2>
          <p className="mt-2 max-w-2xl text-sm text-[var(--betty-text-muted)]">
            {t(`rubric.${row.key}.sub`)}
          </p>
          <p className="mt-3 text-xs text-[var(--betty-text-faint)]">
            {t("maturity.position", { position, total })}
          </p>
        </div>
        <div className="flex min-w-48 flex-col gap-2 border-l border-[var(--betty-border)] pl-5">
          <span className="betty-chip w-fit" data-tone={tone}>
            {`${t("maturity.levelShort", { level: row.level })} · ${t(`maturity.status.${tone}`)}`}
          </span>
          <b className="text-[13px] leading-[18px] font-medium">
            {t("maturity.levelOf", { level: row.level, tag: t(`levels.${row.levelTag}`) })}
          </b>
          <span className="text-xs text-[var(--betty-text-muted)]">{status(row)}</span>
        </div>
      </article>
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
        <Panel title={t("maturity.rubric")}>
          <ol className="grid gap-2">
            {MATURITY_LEVEL_ORDER.map((tag, index) => {
              const level = index + 1;
              const current = level === row.level;
              return (
                <li
                  key={tag}
                  aria-current={current ? "step" : undefined}
                  className={`flex items-center gap-3 rounded-[10px] px-3 py-2 ${current ? "bg-[var(--betty-accent-50)] dark:bg-[var(--betty-accent-950)]" : level > row.level ? "opacity-70" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--betty-border-strong)] text-xs font-semibold text-[var(--betty-text-muted)]"
                  >
                    {level}
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-medium">{t(`levels.${tag}`)}</span>
                  {current ? (
                    <span className="betty-chip">{t("maturity.currentLevel")}</span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </Panel>
        <section className="grid min-w-0 gap-4" aria-labelledby="betty-maturity-as-is">
          <h3 id="betty-maturity-as-is" className="-mb-1 text-base font-semibold">
            {t("maturity.asIs")}
          </h3>
          {column && insights ? (
            <ColumnDetail column={column} insights={insights} risk={tone === "risk"} />
          ) : (
            <dl className="grid">
              <div className="betty-panel grid gap-1">
                <dt className="text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
                  {t("maturity.evidence")}
                </dt>
                <dd className="text-2xl font-semibold">{t("maturity.planned")}</dd>
                <dd className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                  {t("maturity.plannedNote")}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
    </div>
  );
}

/** The heading of the maturity view, over the tab strip. Its text does not wait for the figures. */
export function BettyMaturityHero({ country }: { country: BettyCountryCode }) {
  const t = useTranslations("betty");
  return (
    <BettyHero
      id="betty-maturity-title"
      title={t("executive.ai.maturity.title")}
      copy={
        country === "SG"
          ? t("executive.ai.maturity.summary")
          : t("executive.ai.maturity.countryCopy", { country: t(`countries.${country}`) })
      }
    />
  );
}

/**
 * AI Maturity from the AI reference aggregate, laid out as betty-next's `executive-ai-maturity.tsx`
 * and `sg-ai-insights.tsx`. Only Singapore has maturity data. The written insight, the rubric
 * indicators and the per-dimension signal are not in the aggregate, so they stay out.
 */
export function BettyExecutiveMaturity({ country }: { country: BettyCountryCode }) {
  const t = useTranslations("betty");
  const locale = useLocale();
  const query = useBettyExecutiveAi(
    buildMaturityRubricNames((key) => t(`executive.ai.rubric.${key}.name`)),
    locale,
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const returnRef = useRef<string | null>(null);

  const frame = (body: ReactNode) => (
    <section className="grid min-w-0 gap-4" aria-label={t("executive.ai.maturity.ariaLabel")}>
      {body}
    </section>
  );

  if (country !== "SG") {
    const name = t(`countries.${country}`);
    return frame(
      <div className="betty-panel">
        <BettyState
          kind="empty"
          title={t("executive.ai.maturity.countryUnavailableTitle", { country: name })}
        >
          {t("executive.ai.maturity.countryUnavailableBody", { country: name })}
        </BettyState>
      </div>,
    );
  }
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} header={false} />;
  if (query.isError)
    return frame(
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>,
    );
  const data = query.data;
  if (!data?.maturity)
    return frame(
      <div className="betty-panel">
        <BettyState kind="empty" title={t("executive.ai.maturity.unavailableTitle")}>
          {t("executive.ai.aggregateUnavailable")}
        </BettyState>
      </div>,
    );

  const { dimensions, posture } = data.maturity;
  const { insights } = data;
  const active = dimensions.findIndex((row) => row.key === activeKey);
  return frame(
    <>
      {data.isEstimate ? (
        <p>
          <span className="betty-chip">{t("executive.ai.estimateNote")}</span>
        </p>
      ) : null}
      <PostureCards posture={posture} />
      {active >= 0 ? (
        <DimensionDetail
          row={dimensions[active]!}
          position={active + 1}
          total={dimensions.length}
          insights={insights}
          onBack={() => {
            returnRef.current = activeKey;
            setActiveKey(null);
          }}
        />
      ) : (
        <div className="grid min-w-0 gap-6">
          {insights ? <DumbbellPanel insights={insights} /> : null}
          <Panel
            title={t("executive.ai.maturity.radar")}
            description={t("executive.ai.maturity.radarNote", { count: dimensions.length })}
          >
            <MaturityRadar
              title={t("executive.ai.maturity.currentLevel")}
              points={dimensions.map((row) => ({
                label: t(`executive.ai.rubric.${row.key}.name`),
                level: row.level,
              }))}
            />
          </Panel>
          {insights && insights.working.length + insights.fixing.length > 0 ? (
            <div className="grid min-w-0 gap-6 lg:grid-cols-2">
              {insights.working.length ? (
                <InsightList title={t("executive.ai.maturity.working")} items={insights.working} />
              ) : null}
              {insights.fixing.length ? (
                <InsightList
                  title={t("executive.ai.maturity.fixing")}
                  items={insights.fixing}
                  risk
                />
              ) : null}
            </div>
          ) : null}
          <DimensionCards dimensions={dimensions} returnRef={returnRef} onOpen={setActiveKey} />
        </div>
      )}
      {data.refreshedAt === null ? null : (
        <p className="text-xs text-[var(--betty-text-faint)]">
          {t("executive.ai.refreshed", { time: formatBettyTimestamp(locale, data.refreshedAt) })}
        </p>
      )}
    </>,
  );
}
