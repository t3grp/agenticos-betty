/**
 * The Betty dashboard as the built-in `betty` app under `/apps`: the same
 * page the legacy `/betty` address serves, re-exported so the two addresses
 * cannot drift. New links use this address; `/betty` keeps working. The
 * page itself 404s unless BETTY_RESEARCH_WORKFLOWS_ENABLED=1.
 */
export { default } from "../../../betty/jobs-research/page";
