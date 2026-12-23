"use client";

import { useTranslations } from "next-intl";
import { useBettyBootstrap } from "@/hooks/use-betty-bootstrap";
import type { ReadinessData } from "@/lib/betty/readiness";
import { learningCoverage, readableLabel, validationCheckpoints } from "@/lib/betty/readiness-view";
import type { BettyScope } from "@/lib/betty/scope";
import { BettyBarList } from "./betty-charts";
import { BettyReadinessCalendar } from "./betty-readiness-calendar";
import { BettyState } from "./betty-state";
import { ReadinessNote, ReadinessPanel, ReadinessTable } from "./betty-readiness-parts";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const MUTED = "text-xs text-[var(--betty-text-muted)]";
const CONFIDENCE_TONE: Record<string, string> = { high: "good", medium: "watch", low: "risk" };

/** "auto_classified" as "Auto classified": a review state is a phrase, not a name. */
const phrase = (value: string) => {
  const words = value.replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function ReadinessLearningTab({ data, scope }: { data: ReadinessData; scope: BettyScope }) {
  const t = useTranslations("betty.readiness");
  const bootstrap = useBettyBootstrap(scope);
  const coverage = learningCoverage(data);
  const checkpoints = validationCheckpoints(bootstrap.data?.data.insights ?? []);
  return (
    <div className="grid min-w-0 gap-4">
      <ReadinessPanel title={t("panels.coverage")}>
        <div className="grid min-w-0 gap-4 md:grid-cols-2 md:items-start">
          <div className="grid min-w-0 gap-2">
            <p className={`pb-2 text-right ${MUTED}`}>{t("coverage.enrolments")}</p>
            <BettyBarList
              label={t("panels.coverage")}
              limit={10}
              format={(value) => counts.format(value)}
              items={coverage.categories.flatMap(({ label, enrolments }) =>
                enrolments === null
                  ? []
                  : [{ key: label, label, value: enrolments, accent: false }],
              )}
            />
            {coverage.unmapped === null ? (
              <p className={MUTED}>{t("coverage.unmappedWithheld")}</p>
            ) : coverage.unmapped ? (
              <p className={MUTED}>{t("coverage.unmapped", { count: coverage.unmapped })}</p>
            ) : null}
            {coverage.withheld ? (
              <p className={MUTED}>{t("coverage.withheld", { count: coverage.withheld })}</p>
            ) : null}
          </div>
          <div className="grid min-w-0 gap-2">
            <h3 className="text-[13px] font-semibold">{t("coverage.confidence")}</h3>
            <ul className="grid min-w-0 gap-2">
              {coverage.categories.slice(0, 10).map(({ label, confidence, review }) => (
                <li
                  key={label}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2"
                >
                  <span className={`min-w-0 ${MUTED}`}>{label}</span>
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="betty-chip" data-tone={CONFIDENCE_TONE[confidence]}>
                      {confidence
                        ? t("coverage.level", { level: readableLabel(confidence) })
                        : t("coverage.levelUnknown")}
                    </span>
                    {review && review !== coverage.usualReview ? (
                      <span className="betty-chip">{phrase(review)}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
            {coverage.usualReview ? (
              <p className={MUTED}>
                {t("coverage.usual", { state: phrase(coverage.usualReview).toLowerCase() })}
              </p>
            ) : null}
          </div>
        </div>
      </ReadinessPanel>
      <BettyReadinessCalendar
        rows={data.slices.agg_learning_completion_daily}
        coverage={data.slices.agg_learning_completion_coverage[0]}
      />
      {bootstrap.isError ? (
        <ReadinessPanel title={t("panels.validation")}>
          <BettyState kind="error" title={t("validation.loadError")} />
        </ReadinessPanel>
      ) : null}
      {checkpoints.length ? (
        <ReadinessPanel title={t("panels.validation")}>
          <ReadinessTable
            label={t("panels.validation")}
            columns={[t("validation.checkpoint"), t("validation.state"), t("validation.action")]}
            rows={checkpoints.map(({ headline, state, validated }) => ({
              key: headline,
              cells: [
                headline,
                state || t("missing"),
                t(validated ? "validation.validated" : "validation.review"),
              ],
            }))}
          />
          <ReadinessNote>{t("notes.validation")}</ReadinessNote>
        </ReadinessPanel>
      ) : null}
    </div>
  );
}
