/**
 * Ask a running build the way a signed-out visitor does (#205).
 *
 * `public-catalog-leak.ts` reads the files a build emitted. Most pages are rendered
 * when asked for, so their HTML and their RSC payload exist only as responses, and a
 * layout that sends the whole catalog does it there. This asks for them: with no
 * cookie, for each locale, the sign-in page and the Betty pages, as a browser loads
 * them (HTML), as a client navigation asks for them (RSC), and for a page segment
 * alone, which skips the layouts above it and so cannot be answered by anything they
 * decided. None of the answers may hold gated text. It also reads the headers, because
 * a signed-out visitor may be sent on to the sign-in page, and the page they were
 * refused must still say it is not to be indexed.
 *
 * Needs `next start` (or `next dev`) listening: `bun scripts/public-catalog-responses.ts
 * http://127.0.0.1:3000`. Exit 1 on a leak, or when the scan cannot be trusted: fewer
 * pages read than it should have, per locale.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LOCALES, leakIn, needlesFor, type Needles } from "./public-catalog-leak";

export const PAGES = [
  "/login",
  "/betty",
  "/betty/monthly-perspective",
  "/betty/account-vision",
] as const;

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
  const group = parts[0] === "login" ? "(auth)" : "(dashboard)";
  // "refetch" names the page as the one segment to render again. Without it the server
  // sees a client that already holds the page and answers with an empty stub, which
  // reads clean whatever the page does.
  const page: unknown = ["__PAGE__", {}, null, "refetch"];
  const inner = parts.reduceRight<unknown>(
    (child, part) => [part, { children: child }, null, null],
    page,
  );
  // `[locale]` is a dynamic segment: its key carries the value and the kind.
  const tree = [
    "",
    {
      children: [
        ["locale", locale, "d", null],
        { children: [group, { children: inner }, null, null] },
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
  needles: Needles,
  doFetch: Fetch,
  { minRead = 1, locales = LOCALES }: { minRead?: number; locales?: readonly string[] } = {},
): Promise<ResponseReport> {
  const report: ResponseReport = { read: {}, asked: {}, leaks: [], problems: [] };
  for (const locale of locales) {
    report.read[locale] = 0;
    report.asked[locale] = 0;
    for (const page of PAGES) {
      const path = prefix(locale, page);
      for (const { how, headers } of requestsFor(locale, page)) {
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
        if (status === 200 && body.length > 0) report.read[locale]++;
        for (const hit of leakIn(body, needles)) report.leaks.push(`${label}: ${hit}`);
      }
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
  const report = await scanResponses(
    baseUrl,
    needlesFor(catalog, ["betty"]),
    fetch as unknown as Fetch,
  );
  console.log(JSON.stringify({ read: report.read, asked: report.asked }));
  for (const line of [...report.problems, ...report.leaks]) console.error(line);
  process.exit(report.problems.length + report.leaks.length === 0 ? 0 : 1);
}
/* c8 ignore stop */
