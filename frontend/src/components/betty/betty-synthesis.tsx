"use client";
import "./betty-report.css";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { useBettySynthesis } from "@/hooks/use-betty-synthesis";
import { parseBettyScope, type BettyScope } from "@/lib/betty/scope";
import type { SynthesisData } from "@/lib/betty/synthesis";

import { CellText } from "./betty-aggregate-parts";
import { BettyMetrics } from "./betty-charts";
import { BettyPageSkeleton, BettyState } from "./betty-state";
import { REPORT_CHAPTERS, ReportChapterSection } from "./betty-synthesis-chapter";
import { useChapterContent } from "./betty-synthesis-panels";

/** The chapter in view, from the scroll position, or the one just picked in the chapter bar. */
function useActiveChapter() {
  const [active, setActive] = useState<string>(REPORT_CHAPTERS[0].id);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "-18% 0px -45% 0px", threshold: [0, 0.05, 0.15, 0.3] },
    );
    for (const { id } of REPORT_CHAPTERS) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, []);
  return [active, setActive] as const;
}

function ChapterBar({ country }: { country: string }) {
  const t = useTranslations("betty.synthesis");
  const tCopy = useTranslations("betty.sourceCopy.synthesis");
  const [active, setActive] = useActiveChapter();
  return (
    <nav aria-label={t("sections")} className="grid min-w-0 gap-4">
      <div className="border-b border-[var(--betty-border)] pb-4">
        <p className="text-xs font-medium text-[var(--betty-kicker)]">{t("kind")}</p>
        <p className="mt-2 text-lg font-bold">{country}</p>
      </div>
      <div
        role="group"
        aria-label={tCopy("reportChapters")}
        className="flex overflow-x-auto border-y border-[var(--betty-border)] bg-[var(--betty-surface)]"
      >
        {REPORT_CHAPTERS.map(({ id, key }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={active === id ? "true" : undefined}
            onClick={() => setActive(id)}
            className={`min-w-[172px] border-r border-[var(--betty-border)] px-3 py-3 text-sm font-bold hover:bg-[var(--betty-page)] lg:min-w-0 lg:border-r-0 lg:border-b ${active === id ? "bg-[color-mix(in_srgb,var(--betty-accent-500)_6%,transparent)] text-[var(--betty-kicker)]" : ""}`}
          >
            {t(`chapters.${key}.label`)}
          </a>
        ))}
      </div>
    </nav>
  );
}

function ReportHero({
  data,
  country,
  home,
}: {
  data: SynthesisData;
  country: string;
  home: boolean;
}) {
  const t = useTranslations("betty.synthesis");
  const review = useTranslations("betty.sourceCopy.synthesis.values")("coverageReview");
  const metric = (key: string, value: ReactNode) => ({
    key,
    label: t(`metrics.${key}`),
    value,
    detail: t(`metrics.${key}Detail`),
  });
  return (
    <div className="border-b border-[var(--betty-border)] pb-6">
      <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--betty-kicker)]">
        <span>{t("kind")}</span>
        <span aria-hidden="true" className="size-1 rounded-full bg-[var(--betty-accent-500)]" />
        <span>{country}</span>
      </p>
      <h1
        data-tour="betty-synthesis"
        className="mt-3 max-w-[16ch] text-[32px] leading-[44px] font-semibold sm:max-w-[18ch]"
      >
        {t("title", { country })}
      </h1>
      <p className="mt-2 max-w-3xl text-sm text-[var(--betty-text-muted)]">
        {home ? t("subtitle.home", { country }) : t("subtitle.peer")}
      </p>
      <div className="mt-5">
        <BettyMetrics
          items={[
            metric("workforce", <CellText cell={data.hero.includedWorkforce} />),
            metric("demand", <CellText cell={data.hero.marketDemand} />),
            metric("readiness", review),
            metric("actions", review),
            metric("updated", <CellText cell={data.hero.lastUpdated} />),
          ]}
        />
      </div>
    </div>
  );
}

function Report({ data, scope }: { data: SynthesisData; scope: BettyScope }) {
  const country = useTranslations("betty.countries")(scope.country);
  const content = useChapterContent(data);
  return (
    <section className="mx-auto grid w-full max-w-[1180px] min-w-0 gap-6 pt-1">
      <ChapterBar country={country} />
      <div className="grid min-w-0 gap-8">
        <ReportHero data={data} country={country} home={scope.country === "SG"} />
        {REPORT_CHAPTERS.map((chapter, index) => (
          <ReportChapterSection
            key={chapter.id}
            chapter={chapter}
            content={content[chapter.key] ?? null}
            next={REPORT_CHAPTERS[index + 1]}
            scope={scope}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * The country report: a figure strip and seven chapters. The written conclusion and the insight
 * headlines come from row-level content, so this view leaves them out.
 */
export function BettySynthesis() {
  const t = useTranslations("betty.synthesis");
  const scope = parseBettyScope(useSearchParams());
  const query = useBettySynthesis(scope.country);
  const missing = (note: string) => (
    <div className="betty-panel">
      <BettyState kind="empty" title={t("missing.report")}>
        {note}
      </BettyState>
    </div>
  );
  if (scope.sector !== "all") return missing(t("scopeUnavailable"));
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>
    );
  if (query.data === null) return missing(t("unavailable"));
  return <Report key={scope.country} data={query.data} scope={scope} />;
}
