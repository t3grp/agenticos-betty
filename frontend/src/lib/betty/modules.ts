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
  "phase3",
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
  "phase3",
]);

export function isBettyModuleId(value: string): value is BettyModuleId {
  return (BETTY_MODULE_IDS as readonly string[]).includes(value);
}

/**
 * The dashboard is a built-in app under `/apps`, beside the pages agents
 * publish: its app id is `betty`, so it lives at `/apps/betty` and each
 * module at `/apps/betty/<id>`. The pre-app addresses under `/betty` keep
 * serving the same pages, so links already shared keep working; new links
 * use the app address.
 */
export const BETTY_APP_ID = "betty";
export const BETTY_APP_PATH = `/apps/${BETTY_APP_ID}`;
export const BETTY_LEGACY_PATH = "/betty";

/**
 * Modules that open an app route outside the Betty app instead of a Betty page.
 * Chat is NOT one of them: Ask Betty lives at `/apps/betty/chat` (seeded Betty
 * agent, page context, seed prompts), so it keeps the default module path.
 * betty#160 mapped chat to the platform `/chat` before this page existed; that
 * mapping sent the nav Assistant tab to the generic chat and left the chat
 * page with no header (see the re-review fix note).
 */
export const BETTY_APP_ROUTES: Partial<Record<BettyModuleId, string>> = {};

/**
 * Module ids that are listed but have no BettyOS page: their address returns 404,
 * as betty-next does, instead of a coming-soon placeholder. Settings is NOT here: its native
 * page is the one route (see the settings page), not an app-route mapping.
 */
export const BETTY_HIDDEN_MODULES: ReadonlySet<BettyModuleId> = new Set<BettyModuleId>([
  "knowledge",
]);

/** Path for a module, without the scope query. The Executive is the app root. */
export function bettyModulePath(id: BettyModuleId): string {
  if (id === "exec") return BETTY_APP_PATH;
  return BETTY_APP_ROUTES[id] ?? `${BETTY_APP_PATH}/${id}`;
}

/** The legacy `/betty` address of a module; served, but no longer linked to. */
export function bettyLegacyModulePath(id: BettyModuleId): string {
  if (id === "exec") return BETTY_LEGACY_PATH;
  return `${BETTY_LEGACY_PATH}/${id}`;
}

/** Whether `pathname` is inside the Betty app or its legacy `/betty` mirror. */
export function isBettyPath(pathname: string): boolean {
  return [BETTY_APP_PATH, BETTY_LEGACY_PATH].some(
    (base) => pathname === base || pathname.startsWith(`${base}/`),
  );
}

/** Pages that show a module's screen at another address, as betty-next routes them. */
const MODULE_ALIASES: Readonly<Record<string, BettyModuleId>> = {
  "executive-landscape": "landscape",
  "executive-insights": "exec",
  "executive-maturity": "exec",
  "executive-ai-first": "exec",
};

/** The module whose screen `pathname` shows, or null for a Betty page that is not a module. */
export function bettyModuleForPath(pathname: string): BettyModuleId | null {
  const page = [BETTY_APP_PATH, BETTY_LEGACY_PATH]
    .filter((base) => pathname.startsWith(`${base}/`))
    .map((base) => pathname.slice(base.length + 1))[0];
  if (page !== undefined && Object.hasOwn(MODULE_ALIASES, page))
    return MODULE_ALIASES[page] ?? null;
  return (
    BETTY_MODULE_IDS.find(
      (id) => bettyModulePath(id) === pathname || bettyLegacyModulePath(id) === pathname,
    ) ?? null
  );
}

/** Modules betty-next opens inside another rail row, which stays lit while they are on screen. */
const NAVIGATION_PARENT: Partial<Record<BettyModuleId, BettyModuleId>> = {
  "skills-gap": "readiness",
  reskilling: "readiness",
  pipeline: "market",
  clients: "market",
};

/** The rail row that is current while `id` is on screen. A module without a row lights none. */
export function bettyNavigationModule(id: BettyModuleId): BettyModuleId {
  return NAVIGATION_PARENT[id] ?? id;
}

/**
 * Built modules without a rail row, with their `betty.shell.nav` label keys. Quick search lists them,
 * which is how betty-next reaches the same views.
 */
export const BETTY_SEARCH_MODULES: readonly { module: BettyModuleId; labelKey: string }[] = [
  { module: "skills-gap", labelKey: "skillsGap" },
  { module: "reskilling", labelKey: "reskilling" },
  { module: "pipeline", labelKey: "pipeline" },
  { module: "clients", labelKey: "clients" },
  { module: "ddss-sea", labelKey: "ddssSea" },
  { module: "action", labelKey: "action" },
  { module: "synthesis", labelKey: "synthesis" },
  { module: "internal", labelKey: "internal" },
  { module: "data-flow", labelKey: "dataFlow" },
];
