"use client";

import { useId, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FlaskConical,
  Globe,
  GraduationCap,
  Layers,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  ListFilter,
  Network,
  Newspaper,
  Route,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Triangle,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Link, usePathname } from "@/lib/locale-navigation";
import { bettyScopeQuery, parseBettyScope } from "@/lib/betty/scope";
import {
  BETTY_BUILT_MODULES,
  bettyModuleForPath,
  bettyModulePath,
  bettyNavigationModule,
  type BettyModuleId,
} from "@/lib/betty/modules";

type NavEntry = { key: string; icon: LucideIcon; module?: BettyModuleId };
/**
 * Every built module is a rail destination, grouped as the frozen
 * t3grp/Betty 93d3354 dashboard-nav.ts groups them, with the modules that
 * rail left out placed beside their parent views: skills views under
 * Intelligence after Readiness, commercial views after Market, Action in
 * the playbook, Synthesis in the foresight studio, Source Controls with
 * the top system entries. Canvas and Monthly Perspective are not built
 * modules, so they stay disabled; Knowledge stays hidden.
 */
const SECTIONS: { heading?: string; entries: NavEntry[] }[] = [
  {
    entries: [
      { key: "about", icon: Workflow, module: "architecture" },
      { key: "dataFlow", icon: Network, module: "data-flow" },
      { key: "internal", icon: SlidersHorizontal, module: "internal" },
    ],
  },
  {
    heading: "foresight",
    entries: [
      { key: "canvas", icon: Lightbulb },
      { key: "insights", icon: FlaskConical, module: "insights-to-be-tested" },
      { key: "monthly", icon: Newspaper },
      { key: "synthesis", icon: Layers, module: "synthesis" },
    ],
  },
  {
    heading: "intelligence",
    entries: [
      { key: "exec", icon: LayoutGrid, module: "exec" },
      { key: "landscape", icon: BarChart3, module: "landscape" },
      { key: "readiness", icon: ListFilter, module: "readiness" },
      { key: "skillsGap", icon: Target, module: "skills-gap" },
      { key: "reskilling", icon: GraduationCap, module: "reskilling" },
      { key: "market", icon: TrendingUp, module: "market" },
      { key: "jobsResearch", icon: Newspaper, module: "jobs-research" },
      { key: "pipeline", icon: Route, module: "pipeline" },
      { key: "clients", icon: Users, module: "clients" },
      { key: "ddssSea", icon: Globe, module: "ddss-sea" },
      { key: "accountVision", icon: Building2, module: "account-vision" },
    ],
  },
  {
    heading: "playbook",
    entries: [
      { key: "planning", icon: ClipboardList, module: "automation" },
      { key: "scenario", icon: Workflow, module: "scenario" },
      { key: "action", icon: ListChecks, module: "action" },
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
  function entry({ key, icon: Icon, module }: NavEntry) {
    const label = t(`shell.nav.${key}`);
    const href =
      module === undefined
        ? ""
        : module === "jobs-research"
          ? bettyModulePath(module)
          : `${bettyModulePath(module)}?${query}`;
    const content = (
      <>
        <Icon aria-hidden="true" />
        <span>{label}</span>
      </>
    );
    return module && BETTY_BUILT_MODULES.has(module) ? (
      <Link
        key={key}
        href={href}
        className="betty-nav-entry"
        aria-current={activeModule === module ? "page" : undefined}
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
