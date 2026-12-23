"use client";

import { useId, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  FlaskConical,
  LayoutGrid,
  Lightbulb,
  ListFilter,
  Newspaper,
  TrendingUp,
  Triangle,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Link, usePathname } from "@/lib/locale-navigation";
import { bettyScopeQuery, parseBettyScope } from "@/lib/betty/scope";
import {
  BETTY_APP_PATH,
  BETTY_BUILT_MODULES,
  BETTY_LEGACY_PATH,
  bettyModuleForPath,
  bettyModulePath,
  bettyNavigationModule,
  type BettyModuleId,
} from "@/lib/betty/modules";
import { isWithheldBettyModule } from "@/lib/betty/people-disclosure";

type NavEntry = {
  key: string;
  icon: LucideIcon;
  module?: BettyModuleId;
  /** A Betty page that is not a module, below the app root. */
  page?: string;
};
/**
 * betty-next's rail (NAV_RAIL_SECTIONS in components/betty/data/dashboard-nav.ts), row for row.
 * Phase 3 and Jobs Research exist only in BettyOS, so they keep a row. The other built modules open
 * from quick search and their own addresses, as in betty-next: see `BETTY_SEARCH_MODULES`.
 */
const SECTIONS: { heading?: string; entries: NavEntry[] }[] = [
  { entries: [{ key: "about", icon: Workflow, module: "architecture" }] },
  {
    heading: "foresight",
    entries: [
      { key: "canvas", icon: Lightbulb, module: "account-vision" },
      { key: "insights", icon: FlaskConical, module: "insights-to-be-tested" },
      { key: "monthly", icon: Newspaper, page: "monthly-perspective" },
    ],
  },
  {
    heading: "intelligence",
    entries: [
      { key: "exec", icon: LayoutGrid, module: "exec" },
      { key: "landscape", icon: BarChart3, module: "landscape" },
      { key: "readiness", icon: ListFilter, module: "readiness" },
      { key: "market", icon: TrendingUp, module: "market" },
      { key: "jobsResearch", icon: Newspaper, module: "jobs-research" },
    ],
  },
  {
    heading: "playbook",
    entries: [
      { key: "planning", icon: ClipboardList, module: "automation" },
      { key: "scenario", icon: Workflow, module: "scenario" },
      { key: "phase3", icon: ClipboardCheck, module: "phase3" },
    ],
  },
  {
    heading: "transformation",
    entries: [
      { key: "jobs", icon: Triangle, module: "jtbd" },
      { key: "future", icon: TrendingUp, module: "into-the-future" },
    ],
  },
];

export function BettyModuleNav({ researchEnabled = false }: { researchEnabled?: boolean }) {
  const t = useTranslations("betty");
  const pathname = usePathname();
  const current = bettyModuleForPath(pathname);
  const activeModule = current ? bettyNavigationModule(current) : undefined;
  const query = bettyScopeQuery(parseBettyScope(useSearchParams()));
  const [tab, setTab] = useState("workspace");
  const panelId = useId();
  function entry({ key, icon: Icon, module, page }: NavEntry) {
    const label = t(`shell.nav.${key}`);
    const href = page
      ? `${BETTY_APP_PATH}/${page}`
      : module === undefined
        ? ""
        : module === "jobs-research"
          ? bettyModulePath(module)
          : `${bettyModulePath(module)}?${query}`;
    const isCurrent = page
      ? pathname === href || pathname === `${BETTY_LEGACY_PATH}/${page}`
      : activeModule === module;
    const withheld = module && isWithheldBettyModule(module) ? t("state.withheld") : undefined;
    const content = (
      <>
        <Icon aria-hidden="true" />
        <span>{label}</span>
        {withheld ? <span aria-hidden="true" className="betty-nav-dot" /> : null}
      </>
    );
    return page || (module && BETTY_BUILT_MODULES.has(module)) ? (
      <Link
        key={key}
        href={href}
        className="betty-nav-entry"
        title={withheld}
        aria-current={isCurrent ? "page" : undefined}
      >
        {content}
      </Link>
    ) : (
      <button key={key} type="button" className="betty-nav-entry" disabled aria-disabled="true">
        {content}
      </button>
    );
  }
  return (
    <nav aria-label={t("moduleNavLabel")} className="betty-nav-body">
      <div
        className="betty-nav-tabs"
        role="tablist"
        tabIndex={-1}
        aria-label={t("shell.section")}
        onKeyDown={(event) => {
          if (
            event.key !== "ArrowLeft" &&
            event.key !== "ArrowRight" &&
            event.key !== "Home" &&
            event.key !== "End"
          )
            return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? "workspace"
              : event.key === "End"
                ? "assistant"
                : tab === "workspace"
                  ? "assistant"
                  : "workspace";
          setTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
        }}
      >
        {["workspace", "assistant"].map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-tab={id}
            id={`${panelId}-${id}`}
            aria-controls={panelId}
            tabIndex={tab === id ? 0 : -1}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {t(`shell.${id}`)}
          </button>
        ))}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${panelId}-${tab}`}
        className="betty-nav-tab-panel"
      >
        {tab === "workspace" ? (
          SECTIONS.map((section, index) => (
            <div
              key={section.heading ?? "top"}
              role={section.heading ? "group" : undefined}
              aria-label={section.heading ? t(`shell.groups.${section.heading}`) : undefined}
              className="betty-nav-group"
            >
              {index > 0 && <div className="betty-nav-divider" />}
              {section.heading && (
                <p className="betty-nav-heading">{t(`shell.groups.${section.heading}`)}</p>
              )}
              {section.entries
                .filter(({ module }) => module !== "jobs-research" || researchEnabled)
                .map(entry)}
            </div>
          ))
        ) : (
          <Link
            href={`${bettyModulePath("chat")}?${query}`}
            className="betty-nav-entry"
            aria-current={current === "chat" ? "page" : undefined}
          >
            {t("shell.newChat")}
          </Link>
        )}
      </div>
    </nav>
  );
}
