"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReadinessRow } from "@/lib/betty/readiness";
import {
  learningDays,
  learningPeriods,
  readinessFigure,
  readinessText,
  type LearningDay,
  type LearningGrain,
} from "@/lib/betty/readiness-view";
import { oneDecimal } from "./betty-readiness-charts";
import { ReadinessPanel, ReadinessSelect } from "./betty-readiness-parts";

type Measure = "completions" | "learners";
const DAY = 86_400_000;
const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const months = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MUTED = "text-[var(--betty-text-muted)]";
const tierFill = (tier: number) =>
  tier
    ? // i18n-exempt: CSS color interpolation, not visible copy.
      `color-mix(in oklab, var(--betty-accent-600) ${tier * 20}%, transparent)`
    : "var(--betty-chart-track)";

/** Sunday-first weeks from the first to the last reported day of the year. */
function calendarWeeks(days: LearningDay[]) {
  const first = Date.parse(days[0]!.date);
  const last = Date.parse(days.at(-1)!.date);
  const start = first - new Date(first).getUTCDay() * DAY;
  const weeks = Array.from({ length: Math.floor((last - start) / DAY / 7) + 1 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const time = start + (week * 7 + day) * DAY;
      return time < first || time > last ? null : new Date(time).toISOString().slice(0, 10);
    }),
  );
  const month = (week: number) => new Date(start + week * 7 * DAY).getUTCMonth();
  const opens = weeks.flatMap((_, week) =>
    week === 0 || month(week) !== month(week - 1) ? [week] : [],
  );
  // A label with under three weeks to itself would run into the next one.
  const labels = new Map(
    opens
      .filter((week, index) => (opens[index + 1] ?? Infinity) - week >= 3)
      .map((week) => [week, months.format(start + week * 7 * DAY)]),
  );
  return weeks.map((dates, week) => ({ dates, label: labels.get(week) ?? "" }));
}

/** One year of completions as a grid, with the detail of a chosen day, week or month. */
export function BettyReadinessCalendar({
  rows,
  coverage,
}: {
  rows: ReadinessRow[];
  coverage: ReadinessRow | undefined;
}) {
  const t = useTranslations("betty.readiness.calendar");
  const tReadiness = useTranslations("betty.readiness");
  const { days, partial } = learningDays(rows);
  const years = [...new Set(days.map((day) => day.date.slice(0, 4)))].reverse();
  const [picked, setPicked] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure>("completions");
  const [grain, setGrain] = useState<LearningGrain>("day");
  const [period, setPeriod] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const year = picked && years.includes(picked) ? picked : years[0];
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [year]);
  if (!year) return null;

  const yearDays = days.filter((day) => day.date.startsWith(year));
  const byDate = new Map(yearDays.map((day) => [day.date, day[measure]]));
  const top = Math.max(1, ...yearDays.map((day) => day[measure] ?? 0));
  const periods = learningPeriods(yearDays, grain).reverse();
  const detail = periods.find((entry) => entry.date === period) ?? periods[0]!;
  const window = {
    from: coverage ? readinessText(coverage, "min_date") : "",
    to: coverage ? readinessText(coverage, "max_date") : "",
  };
  const windowLearners = coverage ? readinessFigure(coverage, "total_distinct_learners") : null;
  const total = yearDays.reduce((sum, day) => sum + day.completions, 0);
  return (
    <ReadinessPanel
      title={tReadiness("panels.calendar")}
      description={t("description")}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <ReadinessSelect
            label={t("year")}
            value={year}
            options={years.map((id) => ({ id, label: id }))}
            onChange={(next) => {
              setPicked(next);
              setPeriod(null);
            }}
          />
          <ReadinessSelect<Measure>
            label={t("measure")}
            value={measure}
            options={[
              { id: "completions", label: t("completionsPerDay") },
              { id: "learners", label: t("learnersPerDay") },
            ]}
            onChange={setMeasure}
          />
        </div>
      }
    >
      <div className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className={`text-xs font-medium ${MUTED}`}>
              {t(measure === "completions" ? "completionsPerDay" : "learnersPerDay")}
            </span>
            {measure === "completions" ? (
              <span className={`text-[11px] ${MUTED}`}>
                {window.from && window.to
                  ? t("totalWindow", { count: total, year, ...window })
                  : t("total", { count: total, year })}
              </span>
            ) : null}
          </div>
          <div
            ref={scroller}
            role="region"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users scroll to earlier weeks
            tabIndex={0}
            aria-label={t("grid")}
            className="flex gap-1 overflow-x-auto pb-1"
          >
            {calendarWeeks(yearDays).map(({ dates, label }, week) => (
              <div key={week} className="flex flex-col gap-1">
                <span className={`h-4 w-3 text-[11px] whitespace-nowrap ${MUTED}`}>{label}</span>
                {dates.map((date, day) => {
                  if (!date) return <span key={day} className="size-3" />;
                  const value = byDate.get(date);
                  const tier = value == null ? 0 : Math.ceil((value / top) * 5);
                  return (
                    <span
                      key={day}
                      data-day={date}
                      data-tier={tier}
                      className="size-3 rounded-[4px]"
                      style={{ background: tierFill(tier) }}
                      title={
                        value == null
                          ? t("dayUnknown", { date })
                          : t(measure === "completions" ? "day" : "dayLearners", {
                              date,
                              count: value,
                            })
                      }
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <div className={`flex items-center gap-1.5 text-[11px] ${MUTED}`}>
            {tReadiness("less")}
            {[0, 1, 2, 3, 4, 5].map((tier) => (
              <span
                key={tier}
                aria-hidden="true"
                className="size-3 rounded-[4px]"
                style={{ background: tierFill(tier) }}
              />
            ))}
            {tReadiness("more")}
          </div>
        </div>
        <div className="grid gap-3 rounded-[10px] bg-[var(--betty-page)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className={`text-xs font-medium ${MUTED}`}>{t("detail")}</span>
            <div className="flex items-center gap-2">
              <ReadinessSelect<LearningGrain>
                label={t("grain")}
                value={grain}
                options={(["day", "week", "month"] as const).map((id) => ({
                  id,
                  label: t(`grains.${id}`),
                }))}
                onChange={(next) => {
                  setGrain(next);
                  setPeriod(null);
                }}
              />
              <ReadinessSelect
                label={t("period")}
                value={detail.date}
                options={periods.map(({ date }) => ({ id: date, label: date }))}
                onChange={setPeriod}
              />
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [t("completions"), counts.format(detail.completions)],
              [
                t("learners"),
                detail.learners === null
                  ? t(grain === "day" ? "withheld" : "learnersGrain")
                  : counts.format(detail.learners),
              ],
              [
                t("hours"),
                detail.hours === null ? t("notReported") : oneDecimal.format(detail.hours),
              ],
              [
                t("windowLearners"),
                windowLearners === null ? t("withheld") : counts.format(windowLearners),
              ],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className={`text-[11px] ${MUTED}`}>{term}</dt>
                <dd className="text-sm font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className={`text-[11px] ${MUTED}`}>
            {t("caveat")} {partial ? t("partial") : null}
          </p>
        </div>
      </div>
    </ReadinessPanel>
  );
}
