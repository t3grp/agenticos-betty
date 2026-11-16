"use client";

import { useTranslations } from "next-intl";
import { readinessNumber, type ReadinessRow } from "@/lib/betty/readiness";

/** Missing dates have no cell. Coverage totals are rendered from their own slice. */
export function BettyReadinessCalendar({ rows }: { rows: ReadinessRow[] }) {
  const t = useTranslations("betty.readiness");
  const days = rows
    .flatMap((row) => {
      const date = String(row.values.completion_day ?? "");
      const timestamp = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
      const count = readinessNumber(row, "completions");
      return row.values._pooled === true ||
        !Number.isFinite(timestamp) ||
        count === null ||
        count < 5
        ? []
        : [{ date, timestamp, count }];
    })
    .sort((a, b) => a.timestamp - b.timestamp);
  const first = days[0];
  if (!first) return null;
  const dayMs = 86_400_000;
  const start = first.timestamp - new Date(first.timestamp).getUTCDay() * dayMs;
  const maximum = Math.max(...days.map((day) => day.count));
  const width = (Math.floor((days.at(-1)!.timestamp - start) / dayMs / 7) + 1) * 18;
  return (
    <div className="mb-4 overflow-x-auto">
      <svg
        role="img"
        aria-label={t("panels.calendar")}
        viewBox={`0 0 ${Math.max(126, width)} 126`}
        width={Math.max(126, width)}
        height="126"
      >
        {days.map((day) => (
          <rect
            key={day.date}
            data-day={day.date}
            x={Math.floor((day.timestamp - start) / dayMs / 7) * 18}
            y={new Date(day.timestamp).getUTCDay() * 18}
            width="14"
            height="14"
            rx="2"
            fill="var(--betty-accent-600)"
            opacity={0.25 + (day.count / maximum) * 0.75}
          >
            <title>{t("calendarDay", { date: day.date, count: day.count })}</title>
          </rect>
        ))}
      </svg>
    </div>
  );
}
