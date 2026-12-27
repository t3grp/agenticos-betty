"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { MarketRow } from "@/lib/betty/market";
import { LEVERS, planningMetric, type PlanningData } from "@/lib/betty/planning";
import type { PlanningPanel } from "@/lib/betty/planning-panels";
import {
  exitShares,
  PIPELINE_HORIZONS,
  partnerRates,
  partnerYears,
  rankedPipeline,
  rankedRows,
  releasedMix,
  releasedPlan,
  skillDrill,
  talentFigures,
  type PipelineHorizon,
} from "@/lib/betty/planning-views";
import { BettyBarList, BettyMetrics } from "./betty-charts";
import {
  formatCount,
  formatShare,
  LEVER_COLORS,
  PlanningBars,
  PlanningNote,
  PlanningSplit,
} from "./betty-planning-charts";
import {
  BettyPlannedPanel,
  BettyPlannedTiles,
  BettySegments,
  BettyStateRow,
  usePlanningWithheld,
} from "./betty-planning-parts";

type ViewProps = { panel: PlanningPanel; rows: MarketRow[]; data: PlanningData };

export function usePlanningLabel() {
  const t = useTranslations("betty.planning");
  return (row: { label: string; pooled: boolean }) =>
    row.pooled ? t(/remaining/i.test(row.label) ? "tail" : "pooled") : row.label;
}

/** Title, one line of description and an optional control, as every planning card has them. */
export function PlanningCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="betty-panel">
      <header>
        <div className="min-w-0 flex-1 basis-60">
          <h2>{title}</h2>
          {description ? (
            <p className="betty-panel-description max-w-[36rem]!">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </article>
  );
}

const figure = (value: number) => ({ value, withheld: false });

function Ceiling({ data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const withheld = usePlanningWithheld();
  const plan = releasedPlan(data);
  if (!plan)
    return (
      <BettyStateRow title={t("notAvailable", { title: t("panels.affordable") })}>
        {withheld ?? t("splitWithheld")}
      </BettyStateRow>
    );
  return (
    <PlanningCard
      title={t("panels.affordable")}
      action={
        <span className="flex flex-wrap gap-2">
          <span className="betty-chip">{t("ceilingBasis")}</span>
          <span className="betty-chip">{t("ceilingHires")}</span>
        </span>
      }
    >
      <PlanningBars
        label={t("panels.ceiling")}
        stacked
        height={224}
        format={formatCount}
        rows={[
          {
            label: "FY27",
            pooled: false,
            values: { carried: figure(plan.ending - plan.joiners), new: figure(plan.joiners) },
          },
        ]}
        series={[
          { key: "carried", name: t("labels.carried"), color: "var(--betty-chart-2)" },
          { key: "new", name: t("labels.new"), color: "var(--betty-accent-700)" },
        ]}
      />
    </PlanningCard>
  );
}

function PlannedDetail() {
  const t = useTranslations("betty.planning");
  return (
    <BettyPlannedTiles
      items={(["levelBreakdown", "finalMix"] as const).map((key) => ({
        key,
        label: t(`plannedTiles.${key}.label`),
        note: t(`plannedTiles.${key}.note`),
      }))}
    />
  );
}

function PartnerHeadcount({ rows }: ViewProps) {
  const t = useTranslations("betty.planning");
  const name = usePlanningLabel();
  const partners = partnerYears(rows).map((row) => ({ ...row, label: name(row) }));
  const changes = partners.filter((row) => row.change !== null);
  return (
    <PlanningCard title={t("panels.partnerFte")}>
      <PlanningBars
        label={t("panels.partnerFte")}
        rows={partners}
        format={formatCount}
        height={partners.length * 96 + 80}
        series={[
          { key: "FY25", name: "FY25", color: "var(--betty-chart-2)" },
          { key: "FY26", name: "FY26", color: "var(--betty-accent-400)" },
          { key: "FY27", name: "FY27", color: "var(--betty-accent-700)" },
        ]}
      />
      {changes.length > 0 && (
        <div className="mt-3 grid gap-3">
          <ul className="flex flex-wrap gap-2" aria-label={t("partnerChange")}>
            {changes.map((row) => (
              <li key={row.label} className="betty-chip">
                {t("signedChange", {
                  label: row.label,
                  change: `${row.change! > 0 ? "+" : ""}${formatCount(row.change!)}`,
                })}
              </li>
            ))}
          </ul>
          <PlanningNote>{t("partnerChangeNote")}</PlanningNote>
        </div>
      )}
    </PlanningCard>
  );
}

function PartnerAttrition({ rows, data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const name = usePlanningLabel();
  const exits = exitShares(data);
  const partners = partnerRates(rows).map((row) => ({ ...row, label: name(row) }));
  return (
    <>
      <BettyMetrics
        items={[
          {
            key: "voluntary",
            label: t("exits.voluntaryShare"),
            value: exits ? formatShare(exits.voluntary) : t("missing"),
          },
          {
            key: "other",
            label: t("exits.otherShare"),
            value: exits ? formatShare(exits.other) : t("missing"),
            detail: t("exits.otherNote"),
          },
        ]}
      />
      <PlanningCard title={t("panels.attrition")} description={t("descriptions.attrition")}>
        <PlanningBars
          label={t("panels.attrition")}
          rows={partners}
          format={formatShare}
          height={partners.length * 70 + 80}
          series={[
            { key: "voluntary", name: t("labels.voluntary"), color: "var(--betty-accent-700)" },
            { key: "involuntary", name: t("labels.involuntary"), color: "var(--betty-accent-400)" },
          ]}
        />
      </PlanningCard>
    </>
  );
}

function LeverMix({ data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const mix = releasedMix(data);
  if (!mix) return null;
  return (
    <PlanningCard title={t("panels.leverMix")}>
      <PlanningBars
        label={t("panels.leverMix")}
        stacked
        max={100}
        height={192}
        format={formatShare}
        rows={[
          {
            label: t("leverMixAxis"),
            pooled: false,
            values: {
              build: figure(mix.build),
              buy: figure(mix.buy),
              borrow: figure(mix.borrow),
              rent: figure(mix.rent),
              bot: figure(mix.bot),
            },
          },
        ]}
        series={LEVERS.map((lever) => ({
          key: lever,
          name: t(`labels.${lever}`),
          color: LEVER_COLORS[lever],
        }))}
      />
    </PlanningCard>
  );
}

function LeverOwners({ data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const mix = releasedMix(data);
  const levers = releasedPlan(data)?.levers;
  const missing = t(talentFigures(data).joiners.withheld ? "hidden" : "missing");
  return (
    <PlanningCard title={t("panels.leverOwners")} description={t("descriptions.leverOwners")}>
      <div className="overflow-x-auto">
        <table className="betty-table">
          <caption className="sr-only">{t("panels.leverOwners")}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {t("owners.lever")}
              </th>
              <th scope="col" className="text-left">
                {t("owners.owner")}
              </th>
              <th scope="col" className="text-right">
                {t("owners.share")}
              </th>
              <th scope="col" className="text-right">
                {t("owners.joiners")}
              </th>
            </tr>
          </thead>
          <tbody>
            {LEVERS.map((lever) => (
              <tr key={lever}>
                <th scope="row" className="text-left font-medium!">
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-[3px]"
                      style={{ background: LEVER_COLORS[lever] }}
                    />
                    {t(`labels.${lever}`)}
                  </span>
                </th>
                <td>{t("unavailable")}</td>
                <td className="text-right">{mix ? formatShare(mix[lever]) : t("hidden")}</td>
                <td className="text-right">{levers ? formatCount(levers[lever]) : missing}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3">
        <PlanningNote>{t("owners.pending")}</PlanningNote>
      </div>
    </PlanningCard>
  );
}

const SKILL_ROWS = 8;

function SkillsNeeded({ rows }: ViewProps) {
  const t = useTranslations("betty.planning");
  const withheld = usePlanningWithheld();
  const name = usePlanningLabel();
  const gaps = rankedRows(rows);
  if (gaps.length === 0)
    return (
      <BettyStateRow title={t("notAvailable", { title: t("panels.skillsNeeded") })}>
        {withheld ?? t("noSkillGap")}
      </BettyStateRow>
    );
  return (
    <PlanningCard title={t("panels.skillsNeeded")} description={t("descriptions.skillsNeeded")}>
      <div className="overflow-x-auto">
        <table className="betty-table">
          <caption className="sr-only">{t("panels.skillsNeeded")}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {t("skills.skill")}
              </th>
              <th scope="col" className="text-left">
                {t("skills.gap")}
              </th>
              <th scope="col" className="text-left">
                {t("skills.lever")}
              </th>
            </tr>
          </thead>
          <tbody>
            {gaps.slice(0, SKILL_ROWS).map((row) => (
              <tr key={row.key}>
                <th scope="row" className="text-left">
                  {name({ label: String(row.values.label), pooled: row.values._pooled === true })}
                </th>
                <td>{planningMetric(row) ?? t("hidden")}</td>
                <td>{t("unavailable")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PlanningCard>
  );
}

function LeverSplit({ data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const withheld = usePlanningWithheld();
  const mix = releasedMix(data);
  if (!mix)
    return (
      <BettyStateRow title={t("notAvailable", { title: t("panels.split") })}>
        {withheld ?? t("mixMissing")}
      </BettyStateRow>
    );
  return (
    <PlanningCard title={t("panels.split")} description={t("descriptions.split")}>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <PlanningSplit
          label={t("panels.split")}
          items={LEVERS.map((lever) => ({
            key: lever,
            label: t(`labels.${lever}`),
            value: mix[lever],
          }))}
        />
        <ul className="grid gap-2">
          {LEVERS.map((lever) => (
            <li
              key={lever}
              className="grid gap-1 rounded-[10px] border bg-[var(--betty-page)] px-4 py-3"
              style={{ borderColor: LEVER_COLORS[lever] }}
            >
              <span className="flex items-baseline justify-between gap-3 text-[13px] font-semibold">
                {t(`labels.${lever}`)}
                <span className="tabular-nums">{formatShare(mix[lever])}</span>
              </span>
              <span className="text-xs text-[var(--betty-text-muted)]">
                {t(`leverHints.${lever}`)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </PlanningCard>
  );
}

function SkillDrill({ data }: ViewProps) {
  const t = useTranslations("betty.planning");
  const skills = skillDrill(data);
  if (skills.length === 0) return null;
  const list = (field: "supply" | "demand") =>
    [...skills]
      .sort((a, b) => b[field] - a[field])
      .map((row) => ({ key: row.key, label: row.label, value: row[field], accent: false }));
  return (
    <PlanningCard title={t("panels.skillDrill")} description={t("descriptions.skillDrill")}>
      <div className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {(["supply", "demand"] as const).map((field) => (
            <div key={field} className="grid min-w-0 content-start gap-2">
              <h3 className="text-[13px] font-semibold">{t(`skills.${field}Title`)}</h3>
              <BettyBarList
                label={t(`skills.${field}Title`)}
                items={list(field)}
                limit={SKILL_ROWS}
                format={formatCount}
              />
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="betty-table">
            <caption className="sr-only">{t("panels.skillDrill")}</caption>
            <thead>
              <tr>
                {(["skill", "short", "supply", "demand"] as const).map((key) => (
                  <th key={key} scope="col" className="text-left">
                    {t(`skills.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {skills.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="text-left">
                    {row.label}
                  </th>
                  <td>{formatCount(row.gap)}</td>
                  <td>{formatCount(row.supply)}</td>
                  <td>{formatCount(row.demand)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PlanningCard>
  );
}

function Tracker() {
  const t = useTranslations("betty.planning");
  return <BettyPlannedPanel title={t("trackerPending")}>{t("reasons.tracker")}</BettyPlannedPanel>;
}

const HORIZONS: readonly PipelineHorizon[] = ["fy27", "fy28"];

function ThemePipeline({ rows }: ViewProps) {
  const t = useTranslations("betty.planning");
  const name = usePlanningLabel();
  const [horizon, setHorizon] = useState<PipelineHorizon>("fy27");
  const { themes, withheld, unpriced } = rankedPipeline(rows, horizon);
  const label = (row: MarketRow) =>
    name({ label: String(row.values.label), pooled: row.values._pooled === true });
  return (
    <PlanningCard title={t("panels.themePipeline")} description={t("descriptions.themePipeline")}>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <BettyPlannedPanel title={t("pipeline.quarterly")}>
          {t("pipeline.quarterlyPending")}
        </BettyPlannedPanel>
        <div className="grid min-w-0 content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-[var(--betty-text-muted)]">
              {t("pipeline.ranked")}
            </h3>
            <BettySegments
              label={t("pipeline.horizon")}
              options={HORIZONS.map((id) => ({ id, label: t(`tabs.${id}`) }))}
              value={horizon}
              onChange={setHorizon}
            />
          </div>
          <p className="text-right text-xs font-medium text-[var(--betty-text-muted)]">
            {t(`pipeline.${horizon}`)}
          </p>
          {themes.length > 0 ? (
            <BettyBarList
              label={t("pipeline.rankedFor", { period: PIPELINE_HORIZONS[horizon] })}
              limit={SKILL_ROWS}
              format={formatCount}
              items={themes.map(({ row, value }) => ({
                key: row.key,
                label: label(row),
                value,
                text: planningMetric(row),
                accent: false,
              }))}
            />
          ) : (
            <PlanningNote>{t("pipeline.none")}</PlanningNote>
          )}
          {withheld.length > 0 && (
            <PlanningNote>
              {t("withheldList", { list: withheld.map(label).join(", ") })}
            </PlanningNote>
          )}
          {unpriced.length > 0 && (
            <PlanningNote>
              {t("pipeline.unpriced", { list: unpriced.map(label).join(", ") })}
            </PlanningNote>
          )}
        </div>
      </div>
    </PlanningCard>
  );
}

export const PLANNING_VIEWS: Record<string, (props: ViewProps) => ReactNode> = {
  affordable: Ceiling,
  plannedDetail: PlannedDetail,
  partnerFte: PartnerHeadcount,
  attrition: PartnerAttrition,
  leverMix: LeverMix,
  leverOwners: LeverOwners,
  skillsNeeded: SkillsNeeded,
  split: LeverSplit,
  skillDrill: SkillDrill,
  tracker: Tracker,
  themePipeline: ThemePipeline,
};
