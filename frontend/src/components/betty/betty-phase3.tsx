"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

import { BettyPhase3Artifacts } from "@/components/betty/betty-phase3-artifacts";
import { BettyPhase3Extension } from "@/components/betty/betty-phase3-extensions";
import { BettyPhase3KbIngestion } from "@/components/betty/betty-phase3-kb-ingestion";
import { useBettyPhase3 } from "@/hooks/use-betty-phase3";
import { formatBettyTimestamp } from "@/lib/betty/format";
import {
  PHASE3_EXTENSION_TABS,
  phase3ExtensionByTab,
  type Phase3ExtensionTab,
} from "@/lib/betty/phase3-extensions";
import {
  PHASE3_TOLERANCE_PCT,
  phase3HeadroomFte,
  phase3ReskillBeforeBuyPct,
  phase3VariancePct,
  phase3WithinTolerance,
  type Phase3Data,
} from "@/lib/betty/phase3";

/**
 * Betty Phase 3 — one module over the same spine snapshot: talent spine,
 * the three reconciliations, affordability, the channel routing board,
 * audience briefs, the ATP sign-off queue and agent status, plus the
 * twelve remaining features (connectors, security, deployment, rules,
 * refresh, pilot review, quarterly 5B, care, agent tuning, learning,
 * scale-out, UAT) as extension tabs. Tabs live in `?tab=` so a link
 * reproduces the view (same pattern as BettyPlanning). The core views
 * read the backend synthetic aggregate (lib/betty/phase3.ts) and fall
 * back to a labelled fixture, named as such in the banner, while that
 * API is default-off; the extension tabs read the backend synthetic
 * envelope with no fixture fallback (lib/betty/phase3-extensions.ts)
 * and show an unavailable state while it is default-off. Nothing here can commit headcount,
 * budget or hires — sign-off actions stay disabled because agents draft
 * and named owners sign off outside this page.
 */

const CORE_TABS = [
  "spine",
  "kbIngestion",
  "reconciliations",
  "affordability",
  "routing",
  "briefs",
  "signOff",
  "artifacts",
  "agents",
] as const;
type Phase3CoreTab = (typeof CORE_TABS)[number];
const TABS = [...CORE_TABS, ...PHASE3_EXTENSION_TABS] as const;
type Phase3Tab = Phase3CoreTab | Phase3ExtensionTab;

const CARD =
  "min-w-0 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5";
const MUTED = "text-sm leading-relaxed text-[var(--betty-text-muted)]";
const CHIP =
  "inline-flex items-center rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium";

function isTab(value: string | null): value is Phase3Tab {
  return (TABS as readonly string[]).includes(value ?? "");
}

function Table({
  caption,
  head,
  figures = "",
  children,
}: {
  caption: string;
  head: string[];
  /** Utilities that right-align the columns holding figures. */
  figures?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={`w-full min-w-[40rem] text-left text-sm tabular-nums ${figures}`}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[var(--betty-border)] text-[var(--betty-text-muted)]">
            {head.map((label) => (
              <th key={label} scope="col" className="px-3 py-2 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Row({ cells }: { cells: React.ReactNode[] }) {
  return (
    <tr className="border-b border-[var(--betty-border)] last:border-0">
      {cells.map((cell, index) => (
        <td key={index} className="px-3 py-2 align-top">
          {cell}
        </td>
      ))}
    </tr>
  );
}

export function BettyPhase3() {
  const t = useTranslations("betty.phase3");
  const locale = useLocale();
  const search = useSearchParams();
  const query = useBettyPhase3();
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<Phase3Tab | null>(null);
  const active: Phase3Tab = chosen ?? (isTab(urlTab) ? urlTab : "spine");

  function select(tab: Phase3Tab) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }

  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const data: Phase3Data = query.data;
  const pendingSignOffs = data.signOffQueue.filter(
    (item) => item.state === "inReview" || item.state === "draft",
  ).length;
  const compliance = phase3ReskillBeforeBuyPct(data.routing);
  const extensionFeature = phase3ExtensionByTab(active);

  return (
    <section className="min-w-0 space-y-4">
      <header>
        {/* The toolbar shows the page's name, so its heading is for assistive tech only. */}
        <h1 className="sr-only">{t("title")}</h1>
        <p className={MUTED}>{t("intro")}</p>
      </header>

      {/* Synthetic labelling is part of the page, not a dismissible toast:
          no figure below may be read as a real commitment. */}
      <div role="note" className={`${CARD} border-[var(--betty-accent-500)]`}>
        <p className="text-sm font-semibold">{t("synthetic.title")}</p>
        <p className={MUTED}>
          {t(data.dataSource.origin === "backend" ? "synthetic.backendBody" : "synthetic.body", {
            loadId: data.loadId,
            generatedAt: formatBettyTimestamp(locale, data.generatedAt),
          })}
        </p>
      </div>

      <div role="tablist" aria-label={t("tabsLabel")} className="flex flex-wrap gap-1">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={active === tab}
            onClick={() => select(tab)}
            className={
              active === tab
                ? "min-h-8 rounded-lg bg-[color-mix(in_srgb,var(--betty-accent-500)_8%,var(--betty-surface))] px-3 text-sm font-medium text-[var(--betty-kicker)] pointer-coarse:min-h-11"
                : "min-h-8 rounded-lg px-3 text-sm text-[var(--betty-text-muted)] hover:bg-[var(--betty-border)] hover:text-[var(--betty-text)] pointer-coarse:min-h-11"
            }
          >
            {t(`tabs.${tab}`)}
            {tab === "signOff" && pendingSignOffs > 0 ? ` (${pendingSignOffs})` : ""}
          </button>
        ))}
      </div>

      {active === "spine" && (
        <div className={CARD}>
          <h2 className="text-lg font-semibold">{t("spine.title")}</h2>
          <p className={MUTED}>
            {t("spine.loadReport", {
              received: data.loadReport.received,
              accepted: data.loadReport.accepted,
              quarantined: data.loadReport.quarantined,
              unmatchedJoinPct: data.loadReport.unmatchedJoinPct,
            })}
          </p>
          <Table
            caption={t("spine.title")}
            figures="[&_:is(td,th):nth-child(n+5):nth-child(-n+8)]:text-right [&_td:nth-child(4)]:whitespace-nowrap"
            head={[
              t("columns.account"),
              t("columns.rp"),
              t("columns.skill"),
              t("columns.month"),
              t("columns.ambitionFte"),
              t("columns.atpFte"),
              t("columns.openRoles"),
              t("columns.bookedFte"),
              t("columns.joinState"),
              t("columns.provenance"),
            ]}
          >
            {data.spine.map((row) => (
              <Row
                key={row.spineLineId}
                cells={[
                  row.account,
                  row.rp,
                  row.skill,
                  row.month,
                  row.ambitionFte,
                  row.atpFte,
                  row.openRoles,
                  row.bookedFte ?? "—",
                  <span key="join" className={CHIP}>
                    {t(`spine.joinState.${row.joinState}`)}
                  </span>,
                  t("provenance", {
                    source: t(`sources.${row.source}`),
                    extractDate: row.extractDate,
                    ownerRole: row.ownerRole,
                  }),
                ]}
              />
            ))}
          </Table>
        </div>
      )}

      {active === "reconciliations" && (
        <div className="grid min-w-0 gap-4 xl:grid-cols-3">
          {data.reconciliations.map((row) => {
            const variance = phase3VariancePct(row.leftFte, row.rightFte);
            const within = phase3WithinTolerance(row);
            return (
              <article key={`${row.id}-${row.rp}-${row.month}`} className={CARD}>
                <h2 className="text-lg font-semibold">{t(`reconciliations.${row.id}.title`)}</h2>
                <p className={MUTED}>{t(`reconciliations.${row.id}.body`)}</p>
                <dl className="mt-4 space-y-1 text-sm">
                  <div>{t("reconciliations.scope", { rp: row.rp, month: row.month })}</div>
                  <div>
                    {t("reconciliations.leftRight", { left: row.leftFte, right: row.rightFte })}
                  </div>
                  <div>{t("reconciliations.unmatched", { unmatched: row.unmatchedFte })}</div>
                  <div>{t("reconciliations.exceptions", { count: row.exceptions })}</div>
                </dl>
                <p className="mt-4">
                  <span className={CHIP}>
                    {t(within ? "reconciliations.within" : "reconciliations.breach", {
                      variance: variance.toFixed(1),
                      tolerance: PHASE3_TOLERANCE_PCT,
                    })}
                  </span>
                </p>
                <p className={`mt-2 ${MUTED}`}>
                  {t("provenance", {
                    source: t(`sources.${row.source}`),
                    extractDate: row.extractDate,
                    ownerRole: row.ownerRole,
                  })}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {active === "affordability" && (
        <div className={CARD}>
          <h2 className="text-lg font-semibold">{t("affordability.title")}</h2>
          <p className={MUTED}>{t("affordability.body")}</p>
          <Table
            caption={t("affordability.title")}
            figures="[&_:is(td,th):nth-child(n+3):nth-child(-n+7)]:text-right [&_td:nth-child(2)]:whitespace-nowrap"
            head={[
              t("columns.rp"),
              t("columns.month"),
              t("columns.revenueGrowth"),
              t("columns.affordableFte"),
              t("columns.ambitionFte"),
              t("columns.atpFte"),
              t("columns.headroom"),
              t("columns.provenance"),
            ]}
          >
            {data.affordability.map((row) => (
              <Row
                key={`${row.rp}-${row.month}`}
                cells={[
                  row.rp,
                  row.month,
                  row.revenueGrowthPct === null ? "—" : `${row.revenueGrowthPct}%`,
                  row.affordableFte,
                  row.ambitionFte ?? "—",
                  row.atpFte ?? "—",
                  phase3HeadroomFte(row) ?? "—",
                  <>
                    {row.placeholder && (
                      <span className={CHIP}>{t("affordability.placeholder")}</span>
                    )}{" "}
                    {t("provenance", {
                      source: t(`sources.${row.source}`),
                      extractDate: row.extractDate,
                      ownerRole: row.ownerRole,
                    })}
                  </>,
                ]}
              />
            ))}
          </Table>
        </div>
      )}

      {active === "routing" && (
        <div className={CARD}>
          <h2 className="text-lg font-semibold">{t("routing.title")}</h2>
          <p className={MUTED}>
            {compliance === null
              ? t("routing.noCompliance")
              : t("routing.compliance", { pct: compliance.toFixed(0) })}
          </p>
          <Table
            caption={t("routing.title")}
            head={[
              t("columns.role"),
              t("columns.account"),
              t("columns.rp"),
              t("columns.skill"),
              t("columns.channel"),
              t("columns.ageing"),
              t("columns.rationale"),
              t("columns.provenance"),
            ]}
          >
            {data.routing.map((row) => (
              <Row
                key={row.roleId}
                cells={[
                  row.roleId,
                  row.account,
                  row.rp,
                  row.skill,
                  <span key="channel" className={CHIP}>
                    {t(`routing.channel.${row.channel}`)}
                  </span>,
                  t("routing.ageingDays", { days: row.ageingDays }),
                  t(`routing.rationale.${row.rationale}`),
                  t("provenance", {
                    source: t(`sources.${row.source}`),
                    extractDate: row.extractDate,
                    ownerRole: row.ownerRole,
                  }),
                ]}
              />
            ))}
          </Table>
        </div>
      )}

      {active === "briefs" && (
        <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.briefs.map((brief) => (
            <article key={brief.audience} className={CARD}>
              <h2 className="text-lg font-semibold">{t(`briefs.audience.${brief.audience}`)}</h2>
              <p className={MUTED}>{t(`briefs.scope.${brief.audience}`)}</p>
              <p className="mt-4 flex flex-wrap gap-2">
                <span className={CHIP}>{t(`briefs.state.${brief.state}`)}</span>
                {brief.placeholderAffordability && (
                  <span className={CHIP}>{t("affordability.placeholder")}</span>
                )}
              </p>
              <p className={`mt-2 ${MUTED}`}>
                {t("briefs.meta", {
                  pending: brief.pendingSignOffs,
                  ruleSetVersion: brief.ruleSetVersion,
                })}
              </p>
            </article>
          ))}
        </div>
      )}

      {active === "signOff" && (
        <div className={CARD}>
          <h2 className="text-lg font-semibold">{t("signOff.title")}</h2>
          <p className={MUTED}>{t("signOff.body")}</p>
          <Table
            caption={t("signOff.title")}
            head={[
              t("columns.submission"),
              t("columns.rp"),
              t("columns.cycle"),
              t("columns.revision"),
              t("columns.atpFte"),
              t("columns.state"),
              t("columns.missingRoles"),
              t("columns.action"),
            ]}
          >
            {data.signOffQueue.map((item) => (
              <Row
                key={item.submissionId}
                cells={[
                  item.submissionId,
                  item.rp,
                  item.cycle,
                  item.revision,
                  item.totalAtpFte,
                  <span key="state" className={CHIP}>
                    {t(`signOff.state.${item.state}`)}
                  </span>,
                  item.missingRoles.length
                    ? item.missingRoles.map((role) => t(`signOff.roles.${role}`)).join(", ")
                    : t("signOff.noneMissing"),
                  // No sign action here by design: an agent-drafted page must
                  // not become a commitment path. Owners sign in the decision log.
                  <button
                    key="action"
                    type="button"
                    disabled
                    aria-disabled="true"
                    title={t("signOff.actionUnavailable")}
                    className="min-h-9 rounded-lg border border-[var(--betty-border)] px-3 text-sm font-medium opacity-60"
                  >
                    {t("signOff.action")}
                  </button>,
                ]}
              />
            ))}
          </Table>
        </div>
      )}

      {active === "agents" && (
        <div className={CARD}>
          <h2 className="text-lg font-semibold">{t("agents.title")}</h2>
          <p className={MUTED}>{t("agents.body")}</p>
          <Table
            caption={t("agents.title")}
            head={[
              t("columns.agent"),
              t("columns.state"),
              t("columns.lastRun"),
              t("columns.exceptions"),
              t("columns.owner"),
            ]}
          >
            {data.agents.map((agent) => (
              <Row
                key={agent.agent}
                cells={[
                  t(`agents.name.${agent.agent}`),
                  <span key="state" className={CHIP}>
                    {t(`agents.state.${agent.state}`)}
                  </span>,
                  agent.lastRun ? formatBettyTimestamp(locale, agent.lastRun) : t("agents.never"),
                  agent.exceptions,
                  agent.ownerRole,
                ]}
              />
            ))}
          </Table>
        </div>
      )}

      {active === "kbIngestion" && <BettyPhase3KbIngestion />}

      {active === "artifacts" && <BettyPhase3Artifacts />}

      {extensionFeature && <BettyPhase3Extension featureId={extensionFeature.id} />}
    </section>
  );
}
