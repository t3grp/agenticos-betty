/**
 * The Betty dashboard as the built-in `betty` app under `/apps`: the same
 * page the legacy `/betty` address serves, re-exported so the two addresses
 * cannot drift. New links use this address; `/betty` keeps working.
 */
export { default, generateMetadata } from "../../../betty/monthly-perspective/page";

export const dynamic = "force-dynamic";
