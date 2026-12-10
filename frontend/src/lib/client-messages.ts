/**
 * Which message namespaces a page sends to the browser (#205).
 *
 * The root layout used to hand the whole catalog to the client provider, so any
 * visitor - signed out included - received every namespace in the page HTML.
 * Now a page gets what its code reads, and a namespace marked gated here goes
 * only to a layout that has checked who is asking.
 *
 * `scripts/public-catalog-guard.test.ts` reads the source and holds the lists
 * below equal to what the public pages' code really reads, so a page that
 * starts using a new namespace fails a test instead of showing a key.
 */

import { getMessages } from "next-intl/server";

import { requireBetty } from "@/lib/betty-access";

export type Messages = Record<string, unknown>;

/** Never in the shared payload: a layout adds one only after a server-side check. */
export const GATED_NAMESPACES = ["betty"] as const;

/** What the root layout's own components, the sign-in pages, the legal pages and `error.tsx` read. */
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

/** What a public page outside the sign-in group reads beyond `ROOT_NAMESPACES`, by route directory. */
export const PUBLIC_ROUTE_NAMESPACES = {
  a: ["artifacts", "sharedAttribution", "states", "ui"],
  e: [
    "agents",
    "artifacts",
    "avatarColor",
    "browse",
    "capabilityGuide",
    "codingAccounts",
    "durableTasks",
    "files",
    "hosted",
    "phone",
    "states",
    "time",
    "ui",
  ],
  f: ["publicForm"],
  shared: ["artifacts", "sharedAttribution", "states", "ui"],
} as const satisfies Record<string, readonly string[]>;

export type PublicRoute = keyof typeof PUBLIC_ROUTE_NAMESPACES;

/** Only the named namespaces of a catalog. */
export function pickNamespaces(messages: Messages, names: readonly string[]): Messages {
  const picked: Messages = {};
  for (const name of names) {
    if (name in messages) picked[name] = messages[name];
  }
  return picked;
}

/** The catalog without the named namespaces. */
export function omitNamespaces(messages: Messages, names: readonly string[]): Messages {
  const kept: Messages = {};
  for (const [name, value] of Object.entries(messages)) {
    if (!names.includes(name)) kept[name] = value;
  }
  return kept;
}

/** The root layout's messages: what any visitor, signed in or not, may be sent. */
export async function getRootMessages(): Promise<Messages> {
  return pickNamespaces((await getMessages()) as Messages, ROOT_NAMESPACES);
}

/** A public route's messages: the root's, and what that route reads on top. */
export async function getPublicRouteMessages(route: PublicRoute): Promise<Messages> {
  return pickNamespaces((await getMessages()) as Messages, [
    ...ROOT_NAMESPACES,
    ...PUBLIC_ROUTE_NAMESPACES[route],
  ]);
}

/**
 * The signed-in console's messages: every namespace that is not gated.
 *
 * `betty.tour` is the one piece of gated copy the console itself reads: the
 * walkthrough's stops for the Betty pages. `withBettyTour` is true only for a
 * caller the server has found allowed to read Betty (`requireBetty`), and then
 * only that namespace comes along, never the rest of `betty`.
 */
export async function getAppMessages({
  withBettyTour = false,
}: { withBettyTour?: boolean } = {}): Promise<Messages> {
  const all = (await getMessages()) as Messages;
  const messages = omitNamespaces(all, GATED_NAMESPACES);
  const tour = (all.betty as Messages | undefined)?.tour;
  return withBettyTour && tour ? { ...messages, betty: { tour } } : messages;
}

/**
 * The console's messages and the gated ones.
 *
 * Asks the server itself rather than trusting its caller: a layout calls
 * `enforceBetty()` first, and this still refuses a caller who was not granted, so a
 * second place that reaches for the gated text cannot skip the check. The answer is
 * the request's own (`requireBetty` reads it once per request).
 */
export async function getGatedMessages(): Promise<Messages> {
  if ((await requireBetty()) !== "granted")
    // i18n-exempt: a developer error that no visitor reads; the layouts have already refused them.
    throw new Error("The Betty text is for a granted caller only");
  return (await getMessages()) as Messages;
}
