"use client";

import { useTranslations } from "next-intl";
import { readinessNumber, type ReadinessRow } from "@/lib/betty/readiness";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Only measured pairs produce geometry. The adjacent table names every value. */
export function BettyReadinessChart({
  rows,
  radar = false,
}: {
  rows: ReadinessRow[];
  radar?: boolean;
}) {
  const t = useTranslations("betty.readiness");
  const xField = radar ? "readiness_score" : "mapped_supply";
  const yField = radar ? "target_readiness_score" : "market_demand";
  const points = rows.flatMap((row) => {
    const x = readinessNumber(row, xField);
    const y = readinessNumber(row, yField);
    return x === null || y === null || row.values._pooled === true || (!radar && (x < 5 || y < 5))
      ? []
      : [{ key: row.key, label: String(row.values.skill_name ?? ""), x, y }];
  });
  if (!points.length || (radar && points.length < 3)) return null;
  const maximumX = Math.max(1, ...points.map((point) => point.x));
  const maximumY = Math.max(1, ...points.map((point) => point.y));
  const maximum = Math.max(100, maximumX, maximumY);
  const coordinate = (index: number, value: number) => {
    const angle = (index * 2 * Math.PI) / points.length - Math.PI / 2;
    return `${220 + (Math.cos(angle) * 135 * value) / maximum},${175 + (Math.sin(angle) * 135 * value) / maximum}`;
  };
  return (
    <svg
      role="img"
      aria-label={t(radar ? "panels.radar" : "panels.decision")}
      viewBox="0 0 440 350"
      className="mb-4 max-h-80 w-full text-[var(--betty-text-muted)]"
    >
      {radar ? (
        <>
          {[0.25, 0.5, 0.75, 1].map((scale) => (
            <polygon
              key={scale}
              points={points.map((_, index) => coordinate(index, maximum * scale)).join(" ")}
              fill="none"
              stroke="currentColor"
              opacity="0.15"
            />
          ))}
          {points.map((point, index) => (
            <text
              key={point.key}
              x={coordinate(index, maximum * 1.15).split(",")[0]}
              y={coordinate(index, maximum * 1.15).split(",")[1]}
              textAnchor="middle"
              fill="currentColor"
              fontSize="10"
            >
              {point.label}
            </text>
          ))}
          <polygon
            data-series="target"
            points={points.map((point, index) => coordinate(index, point.y)).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeDasharray="4 4"
          />
          <polygon
            data-series="current"
            points={points.map((point, index) => coordinate(index, point.x)).join(" ")}
            fill="var(--betty-accent-600)"
            fillOpacity="0.15"
            stroke="var(--betty-accent-600)"
          />
          <text x="12" y="330" fill="currentColor" fontSize="11">
            {t("current")}
          </text>
          <text x="110" y="330" fill="currentColor" fontSize="11">
            {t("target")}
          </text>
        </>
      ) : (
        <>
          <path d="M45 20V300H420" fill="none" stroke="currentColor" />
          <text x="220" y="340" textAnchor="middle" fill="currentColor" fontSize="11">
            {t("supplyAxis")}
          </text>
          <text x="45" y="12" fill="currentColor" fontSize="11">
            {t("demandAxis")}
          </text>
          <text x="45" y="316" fill="currentColor" fontSize="10">
            {0}
          </text>
          <text x="420" y="316" textAnchor="end" fill="currentColor" fontSize="10">
            {counts.format(maximumX)}
          </text>
          <text x="40" y="30" textAnchor="end" fill="currentColor" fontSize="10">
            {counts.format(maximumY)}
          </text>
          {points.map((point) => (
            <circle
              key={point.key}
              cx={45 + (point.x / maximumX) * 370}
              cy={300 - (point.y / maximumY) * 270}
              r="5"
              fill="var(--betty-accent-600)"
            >
              <title>{point.label}</title>
            </circle>
          ))}
        </>
      )}
    </svg>
  );
}
