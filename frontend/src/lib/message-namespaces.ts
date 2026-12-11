/**
 * Namespaces sent before a session is known. Keep these lists aligned with the
 * server and client components each layout renders for a signed-out visitor.
 */

/** What the root shell, sign-in, legal pages and `error.tsx` read. */
export const ROOT_NAMESPACES = [
  "auth",
  "chat",
  "common",
  "desktop",
  "errors",
  "invitations",
  "legal",
  "mobile",
  "organizations",
  "pages",
  "start",
  "stepUp",
] as const;

/** Top-level namespaces read by the auth form, metadata and side panel. */
export const SIGN_IN_NAMESPACES = ["auth", "errors", "mobile", "pages"] as const;

/** Namespaces withheld until the server confirms the caller may receive them. */
export const GATED_NAMESPACES = ["betty"] as const;

/** The dashboard, viewer and onboarding layouts render this AuthGuard while signed out. */
const AUTH_GUARD_NAMESPACES = ["auth", "invitations", "layout", "ui"] as const;

/** In-app desktop tools and the public fallback must render before the session renews. */
const DESKTOP_SIGNED_OUT_NAMESPACES = [
  "desktop",
  "start",
  "chat",
  "errors",
  "notifications",
  "triggers",
  "improvement",
] as const;

export const SIGNED_OUT_CONSOLE_NAMESPACES = {
  dashboard: AUTH_GUARD_NAMESPACES,
  viewer: AUTH_GUARD_NAMESPACES,
  onboarding: AUTH_GUARD_NAMESPACES,
  desktop: DESKTOP_SIGNED_OUT_NAMESPACES,
} as const;

export type ConsoleLayout = keyof typeof SIGNED_OUT_CONSOLE_NAMESPACES;
