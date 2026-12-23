"use client";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { BETTY_APP_PATH } from "@/lib/betty/modules";
import { isReleasedBettyTable } from "@/lib/betty/people-disclosure";
import { bettyScopeQuery, type BettyScope } from "@/lib/betty/scope";
import { Link } from "@/lib/locale-navigation";

import { BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

/** The report's chapters: anchor id, catalog key, and the page "Explore more" opens. */
export const REPORT_CHAPTERS = [
  { id: "m1-executive-insights", key: "executive", page: "executive-insights" },
  { id: "m2-talent-landscape", key: "landscape", page: "executive-landscape" },
  { id: "m3-skills-readiness", key: "skills", page: "readiness" },
  { id: "m4-market-intelligence", key: "market", page: "market" },
  { id: "m5-talent-planning", key: "planning", page: "automation" },
  { id: "m6-scenario-planning", key: "scenario", page: "scenario" },
  { id: "m7-jobs-to-be-done", key: "jobs", page: "jtbd" },
] as const;
export type ReportChapter = (typeof REPORT_CHAPTERS)[number];

/** The table behind a chapter the report has no figures for. */
const CHAPTER_TABLE: Partial<Record<ReportChapter["key"], string>> = {
  executive: "insight_card_stream",
  planning: "agg_planning_native",
  scenario: "agg_planning_native",
  jobs: "agg_planning_native",
};

/** What a chapter's three tabs show. A chapter with no content reads "Not available" on each. */
export type ChapterContent = { readout: ReactNode; visuals: ReactNode; basis: ReactNode };
const VIEWS = ["readout", "visuals", "basis"] as const;
type View = (typeof VIEWS)[number];

function ExploreMore({ chapter, scope }: { chapter: ReportChapter; scope: BettyScope }) {
  const t = useTranslations("betty.synthesis");
  const section = t(`chapters.${chapter.key}.label`);
  return (
    <Link
      href={`${BETTY_APP_PATH}/${chapter.page}?${bettyScopeQuery(scope)}`}
      aria-label={t("explore.label", { section })}
      className="grid min-w-0 gap-3 border border-[var(--betty-border)] bg-[var(--betty-surface)] p-3 hover:border-[var(--betty-accent-500)]"
    >
      <span className="min-w-0">
        <span className="block text-xs font-medium text-[var(--betty-kicker)]">
          {t("explore.eyebrow")}
        </span>
        <span className="mt-1 block text-sm font-bold">
          {t("explore.destination", { section })}
        </span>
      </span>
      <span className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--betty-accent-500)] text-sm font-medium text-white pointer-coarse:h-11">
        {t("explore.cta")}
        <ArrowRight aria-hidden="true" size={16} />
      </span>
    </Link>
  );
}

/** One chapter of the report: its heading, three tabs, and the ways on from it. */
export function ReportChapterSection({
  chapter,
  content,
  next,
  scope,
}: {
  chapter: ReportChapter;
  content: ChapterContent | null;
  next: ReportChapter | undefined;
  scope: BettyScope;
}) {
  const t = useTranslations("betty.synthesis");
  const [view, setView] = useState<View>("readout");
  const briefing = chapter.key === "executive";
  const section = t(`chapters.${chapter.key}.label`);
  const title = t(`chapters.${chapter.key}.title`);
  const policy = useTranslations("betty.state")("withheld");
  const table = CHAPTER_TABLE[chapter.key];
  const withheld = table !== undefined && !isReleasedBettyTable(table);
  return (
    <section
      id={chapter.id}
      aria-label={t("slide", { title })}
      className={`grid min-h-[calc(100svh-128px)] min-w-0 scroll-mt-28 content-start gap-4 border border-[var(--betty-border)] p-4 md:p-5 ${briefing ? "bg-[var(--betty-surface)]" : "bg-[var(--betty-page)]"}`}
    >
      <div className="border-b border-[var(--betty-border)] pb-4">
        <p className="text-xs font-medium text-[var(--betty-kicker)]">{section}</p>
        <h2 className="mt-1 text-2xl font-semibold">{title}</h2>
        <div className="mt-3">
          <BettyTabs
            label={t("tabs.label")}
            tabs={VIEWS.map((id) => ({
              id,
              label: t(`tabs.${briefing ? "briefing" : "cockpit"}.${id}`),
            }))}
            value={view}
            onChange={setView}
          />
        </div>
      </div>
      <div
        role="tabpanel"
        aria-label={t(`tabs.${briefing ? "briefing" : "cockpit"}.${view}`)}
        className="min-w-0"
      >
        {content ? (
          content[view]
        ) : (
          <div className="betty-panel">
            <BettyState kind="empty" title={t("missing.title", { section })}>
              {withheld ? policy : t("missing.note")}
            </BettyState>
          </div>
        )}
      </div>
      <div className="grid gap-3 border-t border-[var(--betty-border)] pt-3">
        <ExploreMore chapter={chapter} scope={scope} />
        {next ? (
          <a
            href={`#${next.id}`}
            className="inline-flex w-fit items-center gap-2 text-sm font-bold text-[var(--betty-accent-500)] hover:underline md:justify-self-end dark:text-[var(--betty-kicker)] pointer-coarse:min-h-11"
          >
            {t("next")}
            <ArrowRight aria-hidden="true" size={16} />
          </a>
        ) : null}
      </div>
    </section>
  );
}
