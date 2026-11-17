"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BETTY_COUNTRIES } from "@/lib/betty/scope";
import { readinessNumber, readinessWithheld, type ReadinessRow } from "@/lib/betty/readiness";

const METRICS = ["mapped_supply", "ready_depth", "specialist_supply"] as const;
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** Capability totals repeat across proficiency rows. Read each total once per country. */
export function BettyReadinessPeers({
  peers,
  country,
}: {
  peers: Record<string, ReadinessRow[]>;
  country: string;
}) {
  const t = useTranslations("betty.readiness");
  const labels = useTranslations("betty");
  const [metric, setMetric] = useState<(typeof METRICS)[number]>("mapped_supply");
  const countries = BETTY_COUNTRIES.map(({ code }) => code);
  const byCountry = Object.fromEntries(
    countries.map((code) => [
      code,
      new Map(
        (peers[code] ?? [])
          .filter(
            (row) => row.values._pooled !== true && row.values.readiness_scope !== "out_of_scope",
          )
          .map((row) => [String(row.values.capability_key ?? row.values.skill_name), row]),
      ),
    ]),
  );
  const capabilities = new Map(
    Object.values(byCountry).flatMap((rows) =>
      [...rows.entries()].map(([key, row]) => [key, String(row.values.skill_name ?? key)] as const),
    ),
  );
  if (!capabilities.size) return null;
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 xl:col-span-2">
      <h2 className="font-semibold">{t("panels.peer")}</h2>
      <div className="my-4 flex flex-wrap gap-2">
        {METRICS.map((field) => (
          <button
            key={field}
            type="button"
            aria-pressed={metric === field}
            onClick={() => setMetric(field)}
            className="rounded-lg border border-[var(--betty-border)] px-3 py-2 text-sm"
          >
            {t(`fields.${field}`)}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("panels.peer")}</caption>
          <thead>
            <tr>
              <th scope="col" className="py-3 text-left">
                {t("category")}
              </th>
              {countries.map((code) => (
                <th
                  key={code}
                  scope="col"
                  className={`py-3 text-right ${code === country ? "text-[var(--betty-accent-600)]" : ""}`}
                >
                  {labels(`countries.${code}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...capabilities.entries()].map(([key, label]) => (
              <tr key={key} className="border-t border-[var(--betty-border)]">
                <th scope="row" className="py-3 text-left font-normal">
                  {label}
                </th>
                {countries.map((code) => {
                  const row = byCountry[code]?.get(key);
                  const value = row ? readinessNumber(row, metric) : null;
                  const visible = value !== null && (metric === "ready_depth" || value >= 5);
                  return (
                    <td key={code} className="py-3 pl-4 text-right tabular-nums">
                      {visible
                        ? format.format(value)
                        : t(row && readinessWithheld(row, metric) ? "hidden" : "missing")}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
