"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { useBettyReadinessPillars } from "@/hooks/use-betty-readiness-pillars";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  RESKILLING_PANELS,
  capabilities,
  selectReadinessPanelRows,
} from "@/lib/betty/readiness-panels";
import { readinessNumber } from "@/lib/betty/readiness";
import { BettyReadinessPanel } from "./betty-readiness-panel";
import { BettyReadinessPillars } from "./betty-readiness-supplements";

/**
 * Reskilling — a distinct view on the M3 contract (source route /reskilling:
 * "Reskilling pathways and workforce transition planning inputs"), not a
 * moduleId variant of the readiness view. The pillar rule actions are the
 * transition pathways (Train / Hire / Borrow-Rent / At risk per capability),
 * followed by intervention feasibility, readiness by career band, learning
 * coverage + contributions, and skills at risk.
 */
export function BettyReskilling() {
  const t = useTranslations("betty.readiness");
  const modules = useTranslations("betty.modules");
  const labels = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyReadiness(scope);
  // Supplementary read fails soft only when its tables are not imported yet
  // (the fetcher returns null for a missing table and throws for anything
  // else): a failed read renders the load-error state, and the pathways
  // panel renders as pending rather than failing the view.
  const pillarsQuery = useBettyReadinessPillars(scope);
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  const data = query.data;
  const included = data.slices.dashboard_skills_readiness_rollup.filter(
    (row) => row.values.readiness_scope !== "out_of_scope",
  );
  const unique = capabilities(included);
  const measured = unique.filter(
    (row) =>
      readinessNumber(row, "readiness_score") !== null &&
      readinessNumber(row, "target_readiness_score") !== null,
  );
  const belowTarget = measured.filter(
    (row) =>
      readinessNumber(row, "readiness_score")! < readinessNumber(row, "target_readiness_score")!,
  ).length;
  const panels = RESKILLING_PANELS.map((panel) => ({
    panel,
    rows: selectReadinessPanelRows(data, panel),
  })).filter(({ rows }) => rows.length > 0);
  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{modules("reskilling.title")}</h1>
        <p className="mt-2 text-[var(--betty-text-muted)]">
          {measured.length
            ? t("verdict", {
                measured: measured.length,
                belowTarget,
                country: labels(`countries.${scope.country}`),
              })
            : t("noVerdict", { country: labels(`countries.${scope.country}`) })}
        </p>
      </header>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        {!pillarsQuery.isPending && (
          <BettyReadinessPillars
            pillars={pillarsQuery.data ?? null}
            isError={pillarsQuery.isError}
          />
        )}
        {panels.map(({ panel, rows }) => (
          <BettyReadinessPanel key={panel.id} panel={panel} rows={rows} />
        ))}
      </div>
    </section>
  );
}
