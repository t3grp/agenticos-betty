"use client";
import { useTranslations } from "next-intl";
import type { PlanningData, PlanningModule } from "@/lib/betty/planning";
import { pipelineFigures, talentFigures, type PlanningFigure } from "@/lib/betty/planning-views";
import { BettyMetrics } from "./betty-charts";
import { formatCount } from "./betty-planning-charts";
import { usePlanningWithheld } from "./betty-planning-parts";
import { BettyTabs, type BettyTab } from "./betty-tabs";

const MONEY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

/** Title, headline figures and tabs, in that order on every planning screen. */
export function BettyPlanningHeader({
  moduleId,
  data,
  tabs,
  active,
  onSelect,
}: {
  moduleId: PlanningModule;
  data: PlanningData;
  tabs: readonly BettyTab[];
  active: string;
  onSelect: (tab: string) => void;
}) {
  const t = useTranslations("betty.planning");
  // The headcount intro invites the reader to a simulator that is not there while withheld.
  const withheld = usePlanningWithheld();
  return (
    <>
      <header data-tour={`betty-${moduleId}`}>
        {/* The toolbar shows the page's name, so its heading is for assistive tech only. */}
        <h1 className="sr-only">{t(`titles.${moduleId}`)}</h1>
        {moduleId === "scenario" &&
          active !== "" &&
          !(withheld && active === "headcount-model") && (
            <p className="max-w-2xl text-sm text-[var(--betty-text-muted)]">
              {t(`scenarioIntro.${active}`)}
            </p>
          )}
      </header>
      {moduleId === "automation" && <TalentFigures data={data} />}
      {moduleId === "jtbd" && tabs.length > 0 && <PipelineFigures data={data} />}
      {tabs.length > 1 && (
        <BettyTabs label={t("views")} tabs={tabs} value={active} onChange={onSelect} />
      )}
    </>
  );
}

function TalentFigures({ data }: { data: PlanningData }) {
  const t = useTranslations("betty.planning");
  const figures = talentFigures(data);
  const text = (figure: PlanningFigure) =>
    figure.value === null ? t(figure.withheld ? "hidden" : "missing") : formatCount(figure.value);
  return (
    <BettyMetrics
      items={[
        { key: "ceiling", label: t("figures.ceiling"), value: text(figures.ceiling) },
        {
          key: "joiners",
          label: t("figures.joiners"),
          value: text(figures.joiners),
          detail: t("figures.joinersNote"),
        },
        {
          key: "attrition",
          label: t("figures.attrition"),
          value: text(figures.attrition),
          detail: t("figures.attritionNote"),
        },
        { key: "prior", label: t("figures.prior"), value: text(figures.prior) },
      ]}
    />
  );
}

function PipelineFigures({ data }: { data: PlanningData }) {
  const t = useTranslations("betty.planning");
  const figures = pipelineFigures(data);
  const show = (value: number | null, format: (value: number) => string) =>
    value === null ? t("missing") : format(value);
  const money = (value: number) => MONEY.format(value);
  return (
    <BettyMetrics
      items={[
        {
          key: "themes",
          label:
            figures.sections === null
              ? t("figures.themes")
              : t("figures.themesAcross", { count: figures.sections }),
          value: show(figures.themes, formatCount),
        },
        { key: "fy27", label: t("figures.fy27"), value: show(figures.fy27, money) },
        { key: "fy28", label: t("figures.fy28"), value: show(figures.fy28, money) },
        { key: "deals", label: t("figures.deals"), value: show(figures.deals, formatCount) },
      ]}
    />
  );
}
