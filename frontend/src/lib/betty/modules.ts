/**
 * Betty's module list, in betty-next's order (components/betty/data/dashboard-routes.ts,
 * DASHBOARD_MODULE_ROUTES). `exec` is the Executive module and the section's home page.
 *
 * Executive, Landscape, the three skills routes, Pipeline, Clients, Market, DDSS,
 * Automation, Scenario, JTBD, Into The Future, Account Vision, Insights To Be Tested,
 * Action and Jobs Research are built here.
 * The rest show a "coming soon" state until ported.
 * Titles and descriptions are i18n keys under `betty.modules.<id>`.
 */
export const BETTY_MODULE_IDS = [
  "architecture",
  "data-flow",
  "exec",
  "landscape",
  "readiness",
  "skills-gap",
  "reskilling",
  "pipeline",
  "clients",
  "knowledge",
  "scenario",
  "automation",
  "jtbd",
  "into-the-future",
  "account-vision",
  "insights-to-be-tested",
  "action",
  "synthesis",
  "market",
  "ddss-sea",
  "internal",
  "jobs-research",
  "chat",
  "settings",
] as const;

export type BettyModuleId = (typeof BETTY_MODULE_IDS)[number];

export const BETTY_BUILT_MODULES: ReadonlySet<BettyModuleId> = new Set<BettyModuleId>([
  "exec",
  "landscape",
  "readiness",
  "skills-gap",
  "reskilling",
  "market",
  "ddss-sea",
  "pipeline",
  "clients",
  "automation",
  "scenario",
  "jtbd",
  "into-the-future",
  "account-vision",
  "insights-to-be-tested",
  "action",
  "synthesis",
  "internal",
  "architecture",
  "data-flow",
  "jobs-research",
]);

export function isBettyModuleId(value: string): value is BettyModuleId {
  return (BETTY_MODULE_IDS as readonly string[]).includes(value);
}

/**
 * Modules that open an app route outside `/betty` instead of a Betty page.
 * Chat is NOT one of them: Ask Betty lives at `/betty/chat` (seeded Betty
 * agent, page context, seed prompts), so it keeps the default `/betty/chat`
 * path. betty#160 mapped chat to the platform `/chat` before this page
 * existed; that mapping sent the nav Assistant tab to the generic chat and
 * left `/betty/chat` with no header (see the re-review fix note).
 */
export const BETTY_APP_ROUTES: Partial<Record<BettyModuleId, string>> = {};

/**
 * Module ids that are listed but have no BettyOS page: their /betty address returns 404,
 * as betty-next does, instead of a coming-soon placeholder. Settings is NOT here: its native
 * page at /betty/settings is the one route (see the settings page), not an app-route mapping.
 */
export const BETTY_HIDDEN_MODULES: ReadonlySet<BettyModuleId> = new Set<BettyModuleId>([
  "knowledge",
]);

/**
 * Path for a module, without the scope query. The Executive is the section root;
 * settings resolves to its app route.
 */
export function bettyModulePath(id: BettyModuleId): string {
  if (id === "exec") return "/betty";
  return BETTY_APP_ROUTES[id] ?? `/betty/${id}`;
}

/** The module whose path is `pathname`, or null for a Betty page that is not a module. */
export function bettyModuleForPath(pathname: string): BettyModuleId | null {
  return BETTY_MODULE_IDS.find((id) => bettyModulePath(id) === pathname) ?? null;
}

/** The frozen rail groups skill views under Readiness and commercial views under Market. */
export function bettyNavigationModule(id: BettyModuleId): BettyModuleId {
  if (id === "skills-gap" || id === "reskilling") return "readiness";
  if (id === "pipeline" || id === "clients") return "market";
  return id;
}
