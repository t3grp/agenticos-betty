/**
 * Ask a running build the way a signed-out visitor does (#205).
 *
 * `public-catalog-leak.ts` reads the files a build emitted. Most pages are rendered
 * when asked for, so their HTML and their RSC payload exist only as responses, and a
 * layout that sends the whole catalog does it there. This asks for them: with no
 * cookie, for each locale, the sign-in page and representative console, desktop and
 * Betty routes, as a browser loads them (HTML), as a client navigation asks for them
 * (RSC), and for a page segment alone, which skips the layouts above it and so cannot
 * be answered by anything they decided. It checks each signed-out layout against the
 * namespaces it is allowed to send. It also reads the headers, because a signed-out
 * visitor may be sent on to the sign-in page, and the Betty page must still say it is
 * not to be indexed.
 *
 * Needs `next start` (or `next dev`) listening: `bun scripts/public-catalog-responses.ts
 * http://127.0.0.1:3000`. Exit 1 on a leak, or when the scan cannot be trusted: fewer
 * pages read than it should have, per locale.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GATED_NAMESPACES,
  ROOT_NAMESPACES,
  SIGNED_OUT_CONSOLE_NAMESPACES,
} from "../src/lib/message-namespaces";
import { LOCALES, leakIn, needlesFor, type Needles } from "./public-catalog-leak";

export const PAGES = [
  "/login",
  "/dashboard",
  "/agents",
  "/chat",
  "/projects",
  "/settings",
  "/workflows",
  "/admin",
  "/orgs/00000000-0000-0000-0000-000000000000",
  "/apps",
  "/apps/00000000-0000-0000-0000-000000000000",
  "/oauth/consent",
  "/onboarding",
  "/desktop/blobby",
  "/desktop/quick-ask",
  "/desktop/readiness",
  "/desktop/welcome",
  "/betty",
  "/betty/monthly-perspective",
  "/betty/account-vision",
  "/betty/jobs-research",
] as const;

const DASHBOARD_ROUTE_ROOTS = new Set([
  "dashboard",
  "agents",
  "chat",
  "projects",
  "settings",
  "workflows",
  "admin",
  "orgs",
  "betty",
]);

function routeGroup(path: string): "(auth)" | "(dashboard)" | "(viewer)" | null {
  const parts = path.split("/").filter(Boolean);
  const first = parts[0];
  if (first === "login") return "(auth)";
  if (first === "oauth" || (first === "apps" && parts.length > 1)) return "(viewer)";
  if (first === "apps") return "(dashboard)";
  if (first && DASHBOARD_ROUTE_ROOTS.has(first)) return "(dashboard)";
  return null;
}

/** Namespaces an anonymous response may carry from its root and active layout. */
export function allowedNamespacesFor(path: string): readonly string[] {
  const parts = path.split("/").filter(Boolean);
  const first = parts[0];
  if (first === "login") return ROOT_NAMESPACES;
  if (first === "desktop")
    return [...ROOT_NAMESPACES, ...SIGNED_OUT_CONSOLE_NAMESPACES.desktop];
  const layout = first === "oauth" || (first === "apps" && parts.length > 1) ? "viewer" : "dashboard";
  return [...ROOT_NAMESPACES, ...SIGNED_OUT_CONSOLE_NAMESPACES[layout]];
}

/** Refused-payload needles: gated text and exact namespace-key markers. */
export function needlesForPath(
  path: string,
  namespaceNames: readonly string[],
  catalog: Parameters<typeof needlesFor>[0],
): Needles {
  const allowed = new Set(allowedNamespacesFor(path));
  // Gated Betty sentences can leak without their namespace key. For other refused
  // namespaces, exact serialized keys catch the transfer without matching shared labels.
  const gated = new Set<string>(GATED_NAMESPACES);
  const gatedNeedles = needlesFor(catalog, namespaceNames.filter((name) => gated.has(name)));
  const markers = needlesFor({}, namespaceNames.filter((name) => !allowed.has(name))).markers;
  return {
    texts: gatedNeedles.texts,
    quotedTexts: gatedNeedles.quotedTexts,
    templateFragments: gatedNeedles.templateFragments,
    markers,
  };
}

export type Fetch = (
  url: string,
  init: { headers: Record<string, string>; redirect: "follow" | "manual" },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface ResponseReport {
  /** Per locale: responses that answered with a page, and how many were asked. */
  read: Record<string, number>;
  asked: Record<string, number>;
  /** `how locale path: what` for each leak. */
  leaks: string[];
  /** Why the scan cannot be trusted. */
  problems: string[];
}

const prefix = (locale: string, path: string) => (locale === "en" ? path : `/${locale}${path}`);

/**
 * The tree a client sends with a navigation to say which layouts it already holds.
 * With every layout named, the server answers with the page segment alone.
 */
export function stateTree(locale: string, path: string): string {
  const parts = path.split("/").filter(Boolean);
  const group = routeGroup(path);
  // "refetch" names the page as the one segment to render again. Without it the server
  // sees a client that already holds the page and answers with an empty stub, which
  // reads clean whatever the page does.
  const page: unknown = ["__PAGE__", {}, null, "refetch"];
  const inner = parts.reduceRight<unknown>(
    (child, part) => [part, { children: child }, null, null],
    page,
  );
  // `[locale]` is a dynamic segment: its key carries the value and the kind.
  const route = group ? [group, { children: inner }, null, null] : inner;
  const tree = [
    "",
    {
      children: [
        ["locale", locale, "d", null],
        { children: route },
        null,
        null,
      ],
    },
    null,
    null,
  ];
  return encodeURIComponent(JSON.stringify(tree));
}

/** The requests to make for one page, each labelled by how it asks. */
export function requestsFor(locale: string, path: string) {
  const rsc = { RSC: "1" };
  return [
    { how: "html", headers: {} as Record<string, string> },
    { how: "rsc", headers: { ...rsc } },
    {
      how: "rsc-page-segment",
      headers: { ...rsc, "Next-Router-State-Tree": stateTree(locale, path) },
    },
    {
      how: "rsc-prefetch-segment",
      headers: {
        ...rsc,
        "Next-Router-Prefetch": "1",
        "Next-Router-Segment-Prefetch": "/_tree",
        "Next-Router-State-Tree": stateTree(locale, path),
      },
    },
  ];
}

export async function scanResponses(
  baseUrl: string,
  needles: Needles | ((page: string) => Needles),
  doFetch: Fetch,
  { minRead = 1, locales = LOCALES }: { minRead?: number; locales?: readonly string[] } = {},
): Promise<ResponseReport> {
  const report: ResponseReport = { read: {}, asked: {}, leaks: [], problems: [] };
  for (const locale of locales) {
    report.read[locale] = 0;
    report.asked[locale] = 0;
    for (const page of PAGES) {
      const path = prefix(locale, page);
      const requests = requestsFor(locale, page);
      const pageNeedles = typeof needles === "function" ? needles(page) : needles;
      let pageRead = 0;
      for (const { how, headers } of requests) {
        report.asked[locale]++;
        const label = `${how} ${locale} ${path}`;
        let body: string;
        let status: number;
        try {
          const answer = await doFetch(new URL(path, baseUrl).toString(), {
            headers,
            redirect: "follow",
          });
          status = answer.status;
          body = await answer.text();
        } catch (error) {
          report.problems.push(`${label}: no answer (${String(error)})`);
          continue;
        }
        // A page, not an error: an error page is read too, but it is not what is asked for.
        if (status === 200 && body.length > 0) {
          report.read[locale]++;
          pageRead++;
        }
        for (const hit of leakIn(body, pageNeedles)) report.leaks.push(`${label}: ${hit}`);
      }
      if (pageRead < requests.length)
        report.problems.push(`${locale} ${path}: read ${pageRead} responses, need ${requests.length}`);
      // The refusal itself: asked without following, so the first answer is the one read.
      const first = await doFetch(new URL(path, baseUrl).toString(), {
        headers: {},
        redirect: "manual",
      }).catch(() => null);
      if (page.startsWith("/betty")) {
        const robots = first?.headers.get("x-robots-tag") ?? "";
        if (!/noindex/i.test(robots))
          report.problems.push(`${locale} ${path}: first answer has no noindex header`);
      }
    }
    if (report.read[locale] < minRead)
      report.problems.push(`${locale}: read ${report.read[locale]} pages, need ${minRead}`);
  }
  return report;
}

/* c8 ignore start - the command line wrapper; the scan above is what the tests drive. */
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const baseUrl = process.argv[2] ?? "http://127.0.0.1:3000";
  const catalog = JSON.parse(readFileSync("messages/en.json", "utf8"));
  const namespaceNames = Object.keys(catalog);
  const report = await scanResponses(
    baseUrl,
    (page) => needlesForPath(page, namespaceNames, catalog),
    fetch as unknown as Fetch,
  );
  console.log(JSON.stringify({ read: report.read, asked: report.asked }));
  for (const line of [...report.problems, ...report.leaks]) console.error(line);
  process.exit(report.problems.length + report.leaks.length === 0 ? 0 : 1);
}
/* c8 ignore stop */
