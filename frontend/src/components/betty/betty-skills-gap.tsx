"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  SKILLS_GAP_PANELS,
  capabilities,
  selectReadinessPanelRows,
} from "@/lib/betty/readiness-panels";
import {
  buildSkillsGapQuadrant,
  readinessNumber,
  type SkillsGapQuadrantPoint,
} from "@/lib/betty/readiness";
import { BettyReadinessPanel } from "./betty-readiness-panel";
import { BettyReadinessPeers } from "./betty-readiness-peers";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/**
 * Capabilities with market demand but no supply data: counted, never plotted
 * and never shown as zero. Renders nothing at zero.
 */
function BettySkillsGapUnplotted({ count }: { count: number }) {
  const t = useTranslations("betty.readiness");
  if (count <= 0) return null;
  return (
    <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
      {t("skillsGap.unplotted", { count })}
    </p>
  );
}

/** Capabilities with a count under five: not ranked, plotted or decided, and not named. */
function BettySkillsGapWithheld({ count }: { count: number }) {
  const t = useTranslations("betty.readiness");
  if (count <= 0) return null;
  return (
    <p className="mt-3 text-sm text-[var(--betty-text-muted)]">
      {t("skillsGap.withheld", { count })}
    </p>
  );
}

/**
 * Demand-supply decision field (source: M3DecisionField over the quadrant
 * rows). Each displayed capability is a dot plus a table row naming it: the
 * scatter alone never carries the decision.
 */
export function BettySkillsGapQuadrant({
  points,
  unplotted,
  withheld,
}: {
  points: SkillsGapQuadrantPoint[];
  unplotted: number;
  withheld: number;
}) {
  const t = useTranslations("betty.readiness");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  if (!points.length) return null;
  return (
    <article className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5 xl:col-span-2">
      <h2 className="mb-4 font-semibold">{t("panels.decision")}</h2>
      <svg
        role="img"
        aria-label={t("panels.decision")}
        viewBox="0 0 440 350"
        className="mb-4 max-h-80 w-full text-[var(--betty-text-muted)]"
      >
        <path d="M45 20V300H420" fill="none" stroke="currentColor" />
        <text x="220" y="340" textAnchor="middle" fill="currentColor" fontSize="11">
          {t("supplyAxis")}
        </text>
        <text x="45" y="12" fill="currentColor" fontSize="11">
          {t("demandAxis")}
        </text>
        {points.map((point) => (
          <circle
            key={point.capability}
            cx={45 + (point.supplyIndex / 100) * 370}
            cy={300 - (point.demandIndex / 100) * 270}
            r="6"
            fill="var(--betty-accent-600)"
          >
            <title>{point.capability}</title>
          </circle>
        ))}
      </svg>
      <table className="w-full text-sm">
        <caption className="sr-only">{t("panels.decision")}</caption>
        <thead>
          <tr>
            <th scope="col" className="pb-3 text-left">
              {t("category")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("skillsGap.supply")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("skillsGap.demand")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("skillsGap.decision")}
            </th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.capability} className="border-t border-[var(--betty-border)]">
              <th scope="row" className="py-3 pr-4 text-left font-normal">
                {point.capability}
              </th>
              <td className="py-3 text-right tabular-nums">
                {`${counts.format(point.supply)} (${point.supplyIndex})`}
              </td>
              <td className="py-3 text-right tabular-nums">
                {`${counts.format(point.demand)} (${point.demandIndex})`}
              </td>
              <td className="py-3 text-right">
                {tSourceCopy(`readiness.decisions.${point.decision}`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm text-[var(--betty-text-muted)]">{t("skillsGap.quadrantNote")}</p>
      <BettySkillsGapUnplotted count={unplotted} />
      <BettySkillsGapWithheld count={withheld} />
    </article>
  );
}

/**
 * Skills Gap — a distinct view on the M3 contract (source route /skills-gap:
 * "Capability gaps, quadrant inputs, and prioritized workforce actions"),
 * not a moduleId variant of the readiness view. Demand-supply quadrant
 * (ranked top 8, displaying top 5), gap-to-target, skill breadth, capability
 * adjacency, skills at risk, evidence source mix, and the peer benchmark.
 */
export function BettySkillsGap() {
  const t = useTranslations("betty.readiness");
  const modules = useTranslations("betty.modules");
  const labels = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyReadiness(scope);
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
  const quadrant = buildSkillsGapQuadrant(included);
  const panels = SKILLS_GAP_PANELS.map((panel) => ({
    panel,
    rows: selectReadinessPanelRows(data, panel),
  })).filter(({ rows }) => rows.length > 0);
  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{modules("skills-gap.title")}</h1>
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
        {quadrant.displayed.length ? (
          <BettySkillsGapQuadrant
            points={quadrant.displayed}
            unplotted={quadrant.unplotted}
            withheld={quadrant.withheld}
          />
        ) : (
          <div className="min-w-0">
            <p role="status">{t("skillsGap.quadrantPending")}</p>
            <BettySkillsGapUnplotted count={quadrant.unplotted} />
            <BettySkillsGapWithheld count={quadrant.withheld} />
          </div>
        )}
        <BettyReadinessPeers peers={data.peers} country={scope.country} />
        {panels.map(({ panel, rows }) => (
          <BettyReadinessPanel key={panel.id} panel={panel} rows={rows} />
        ))}
      </div>
    </section>
  );
}
