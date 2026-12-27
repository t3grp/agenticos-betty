"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useBettyReadiness } from "@/hooks/use-betty-readiness";
import { useBettyReadinessExploration } from "@/hooks/use-betty-readiness-exploration";
import { useBettyReadinessPillars } from "@/hooks/use-betty-readiness-pillars";
import type { ReadinessData } from "@/lib/betty/readiness";
import {
  READINESS_TABS,
  capabilityGaps,
  learningCoverage,
  readinessCapabilities,
  readinessDecisions,
  readinessTabSlug,
  type ReadinessTab,
} from "@/lib/betty/readiness-view";
import { parseBettyScope } from "@/lib/betty/scope";
import { ReadinessCapabilityTab } from "./betty-readiness-capability";
import { BettyReadinessExploration } from "./betty-readiness-exploration";
import { ReadinessLearningTab } from "./betty-readiness-learning";
import { ReadinessDemandSupplyTab, ReadinessSnapshotTab } from "./betty-readiness-snapshot";
import { BettyPageSkeleton, BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

/** Skills readiness. The skills gap and reskilling addresses open this same page, as in betty-next. */
export function BettyReadiness() {
  const t = useTranslations("betty.readiness");
  const labels = useTranslations("betty");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyReadiness(scope);
  // These reads give null or [] while their tables are not imported and fail on anything else, so
  // a failed read shows its own error and never takes the page down.
  const pillars = useBettyReadinessPillars(scope);
  const exploration = useBettyReadinessExploration(scope);
  const urlTab = search.get("tab");
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const country = labels(`countries.${scope.country}`);

  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState
          kind="error"
          title={t("loadError")}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </div>
    );
  const data = query.data;
  const hasSkills = data.slices.dashboard_skills_readiness_rollup.length > 0;
  const hasLearning = data.slices.dashboard_learning_capability_rollup.length > 0;
  if (scope.sector !== "all" || (!hasSkills && !hasLearning))
    return (
      <div className="betty-panel">
        <BettyState kind="empty" title={t("empty.title", { country })}>
          {t(scope.sector === "all" ? "empty.country" : "scopeUnavailable")}
        </BettyState>
      </div>
    );

  // A tab whose panels would all be empty is not offered. A failed exploration read keeps its tab,
  // so the error can be seen.
  const offered: Record<ReadinessTab, boolean> = {
    capability: hasSkills,
    readiness: hasSkills,
    demandSupply: hasSkills,
    learning: hasLearning,
    exploration: exploration.isError || (exploration.data?.length ?? 0) > 0,
    fde: true,
  };
  const tabs = READINESS_TABS.filter((tab) => offered[tab]);
  const requested = selectedTab ?? urlTab;
  const active = tabs.find((tab) => readinessTabSlug(tab) === requested) ?? tabs[0]!;
  function setActive(tab: ReadinessTab) {
    const slug = readinessTabSlug(tab);
    setSelectedTab(slug);
    const params = new URLSearchParams(search.toString());
    params.set("tab", slug);
    window.history.replaceState(window.history.state, "", `?${params.toString()}`);
  }
  return (
    <section className="grid min-w-0 gap-4">
      <ReadinessHero data={data} country={country} />
      <div className="min-w-0">
        <BettyTabs
          label={t("sections")}
          tabs={tabs.map((id) => ({ id, label: t(`tabs.${id}`) }))}
          value={active}
          onChange={setActive}
        />
      </div>
      <div role="tabpanel" aria-label={t(`tabs.${active}`)} className="min-w-0">
        {active === "capability" ? (
          <ReadinessCapabilityTab
            data={data}
            country={scope.country}
            pillars={pillars.data}
            pillarsError={pillars.isError}
          />
        ) : active === "readiness" ? (
          <ReadinessSnapshotTab data={data} countryName={country} />
        ) : active === "demandSupply" ? (
          <ReadinessDemandSupplyTab data={data} />
        ) : active === "learning" ? (
          <ReadinessLearningTab data={data} scope={scope} />
        ) : active === "exploration" ? (
          <BettyReadinessExploration
            groups={exploration.data ?? []}
            isError={exploration.isError}
            onRetry={() => {
              void exploration.refetch();
            }}
          />
        ) : (
          <section className="overflow-hidden rounded-2xl border border-dashed border-[var(--betty-border-strong)]">
            <h2 className="border-b border-dashed border-[var(--betty-border)] bg-[var(--betty-surface)] px-4 py-2.5 text-xs font-medium text-[var(--betty-text-muted)]">
              {t("fdeTitle")}
            </h2>
            <p className="betty-state-planned flex min-h-[106px] items-end rounded-none border-0 px-4 py-2 text-[13px] text-[var(--betty-text-muted)]">
              {t("fdePlanned")}
            </p>
          </section>
        )}
      </div>
    </section>
  );
}

/** The verdict, one paragraph and four decision cards; a card with no rows behind it says why. */
function ReadinessHero({ data, country }: { data: ReadinessData; country: string }) {
  const t = useTranslations("betty.readiness");
  const measured = capabilityGaps(readinessCapabilities(data)).filter((gap) => gap.gap !== null);
  const belowTarget = measured.filter((gap) => gap.gap! > 0).length;
  const skills = data.slices.dashboard_skills_readiness_rollup.length > 0;
  const { executive, sponsor, actionable, learning } = readinessDecisions(data);
  const cards = [
    { id: "executive", variant: executive },
    { id: "sponsor", variant: sponsor === "met" ? "met" : sponsor && "gap" },
    { id: "action", variant: actionable ? "ready" : null },
    { id: "learning", variant: learning ? "ready" : null },
  ] as const;
  const values = typeof sponsor === "object" && sponsor ? sponsor : {};
  return (
    <header className="grid min-w-0 gap-4">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-semibold text-balance">
          {!skills
            ? t("learningVerdict", { country, count: learningCoverage(data).categories.length })
            : measured.length
              ? t("verdict", { country, measured: measured.length, belowTarget })
              : t("noVerdict", { country })}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--betty-text-muted)]">
          {t(!skills ? "hero.learning" : measured.length ? "hero.copy" : "hero.noTarget", {
            country,
          })}
        </p>
      </div>
      {skills ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ id, variant }) => {
            const key = variant ?? "none";
            return (
              <li key={id} className="betty-panel flex flex-col gap-1">
                <span className="min-h-6 text-[13px] font-medium text-[var(--betty-text-muted)]">
                  {t(`decisions.${id}.label`)}
                </span>
                <strong className="text-base font-semibold">
                  {variant ? t(`decisions.${id}.${key}.title`, values) : t("unavailable")}
                </strong>
                <span className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
                  {t(`decisions.${id}.${key}.detail`, values)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </header>
  );
}
