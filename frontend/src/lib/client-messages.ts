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

import { cookies } from "next/headers";
import { getMessages } from "next-intl/server";

import { requireBetty } from "@/lib/betty-access";
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/session-cookie";
import { backendFetch } from "@/lib/server-api";
import { readBettyPrivateJson } from "@/lib/betty/private-runtime";
import {
  GATED_NAMESPACES,
  ROOT_NAMESPACES,
  SIGNED_OUT_CONSOLE_NAMESPACES,
  type ConsoleLayout,
} from "@/lib/message-namespaces";

export {
  ROOT_NAMESPACES,
  SIGNED_OUT_CONSOLE_NAMESPACES,
  SIGN_IN_NAMESPACES,
  GATED_NAMESPACES,
} from "@/lib/message-namespaces";
export type { ConsoleLayout } from "@/lib/message-namespaces";

export type Messages = Record<string, unknown>;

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

type ConsoleSessionState = "signed-in" | "session-expired" | "signed-out";

/** Check the access cookie before sending signed-in console copy. */
async function getConsoleSessionState(): Promise<ConsoleSessionState> {
  const jar = await cookies();
  const accessToken = jar.get(ACCESS_TOKEN_COOKIE)?.value;

  if (accessToken) {
    try {
      await backendFetch<unknown>("/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      return "signed-in";
    } catch {
      // A refresh cookie can still renew an expired access cookie.
    }
  }

  return jar.get(REFRESH_TOKEN_COOKIE) ? "session-expired" : "signed-out";
}

/**
 * The messages for one console layout. A visitor without a refresh cookie gets
 * only the namespaces its signed-out shell reads. A renewable session gets no
 * messages until the browser refreshes with its new access cookie. A confirmed
 * session receives the non-Betty catalog, plus Betty tour copy only when
 * `requireBetty` grants access.
 */
export async function getConsoleMessages(
  layout: ConsoleLayout,
  { withBettyTour = false }: { withBettyTour?: boolean } = {},
): Promise<Messages | null> {
  const all = (await getMessages()) as Messages;
  const session = await getConsoleSessionState();
  if (session === "session-expired") return null;
  if (session === "signed-out")
    return pickNamespaces(all, SIGNED_OUT_CONSOLE_NAMESPACES[layout]);

  const messages = omitNamespaces(all, GATED_NAMESPACES);
  const access = withBettyTour ? await requireBetty() : "denied";
  const privateBetty =
    access === "granted" ? getPrivateBettyMessages(all) : undefined;
  const tour = privateBetty?.tour;
  return access === "granted" && tour ? { ...messages, betty: { tour } } : messages;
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
  const messages = (await getMessages()) as Messages;
  return { ...messages, betty: getPrivateBettyMessages(messages) };
}

/** Read the private Betty copy only after the caller's server-side access check. */
function getPrivateBettyMessages(messages: Messages): Messages {
  const privateCatalog = readBettyPrivateJson<Messages>(
    process.env,
    "BETTY_PRIVATE_MESSAGES_FILE",
  );
  const privateBetty = privateCatalog.betty;

  if (
    Object.keys(privateCatalog).length !== 1 ||
    !hasMessageShape(messages.betty, privateBetty)
  ) {
    throw new Error("Betty private messages do not match the public placeholder keys");
  }

  return privateBetty as Messages;
}

function hasMessageShape(template: unknown, candidate: unknown): boolean {
  if (template === null || typeof template !== "object")
    return candidate === null || typeof candidate === typeof template;
  if (Array.isArray(template)) {
    return (
      Array.isArray(candidate) &&
      template.length === candidate.length &&
      template.every((value, index) => hasMessageShape(value, candidate[index]))
    );
  }
  if (
    !candidate ||
    typeof candidate !== "object" ||
    Array.isArray(candidate)
  )
    return false;

  const expected = Object.keys(template);
  const actual = Object.keys(candidate);
  return (
    expected.length === actual.length &&
    expected.every((key) => key in candidate && hasMessageShape(
      (template as Record<string, unknown>)[key],
      (candidate as Record<string, unknown>)[key],
    ))
  );
}
