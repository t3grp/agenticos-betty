import "server-only";

/** The server-only switch for the jobs-research page, nav and onboarding step. */
export function isBettyResearchEnabled(): boolean {
  return process.env.BETTY_RESEARCH_WORKFLOWS_ENABLED === "1";
}
