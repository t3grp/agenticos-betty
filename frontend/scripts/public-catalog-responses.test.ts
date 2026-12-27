// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  PAGES,
  allowedNamespacesFor,
  needlesForPath,
  requestsFor,
  scanResponses,
  stateTree,
  type Fetch,
} from "./public-catalog-responses";
// Next's own validator, an internal module with no public export: the scanner's router-state
// headers are checked with the same function the server runs, so a header the server would
// refuse fails here. It can move in a Next upgrade; this import is what to look at then.
import { parseAndValidateFlightRouterState } from "next/dist/server/app-render/parse-and-validate-flight-router-state";

import { needlesFor } from "./public-catalog-leak";

const SENTENCE = "The planning view withholds counts under five.";
const needles = needlesFor(
  { betty: { a: SENTENCE }, other: { b: "Something else entirely here." } },
  ["betty"],
);

interface Answer {
  status?: number;
  body?: string;
  robots?: string;
}

/** A server that answers every request with `answer(url, headers, redirect)`. */
const server =
  (answer: (url: string, headers: Record<string, string>, redirect: string) => Answer): Fetch =>
  async (url, init) => {
    const {
      status = 200,
      body = "<html>sign in</html>",
      robots,
    } = answer(url, init.headers, init.redirect);
    return {
      status,
      headers: { get: (name) => (name.toLowerCase() === "x-robots-tag" ? (robots ?? null) : null) },
      text: async () => body,
    };
  };

const noindexed = (url: string) =>
  new URL(url).pathname.includes("/betty") ? "noindex" : undefined;

describe("asking a build as a signed-out visitor", () => {
  it("passes when no answer holds gated text and every locale was read", async () => {
    const report = await scanResponses(
      "http://x",
      needles,
      server((url) => ({ robots: noindexed(url) })),
    );
    expect(report.leaks).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(report.read).toEqual(
      Object.fromEntries(["en", "pl", "de", "tr"].map((locale) => [locale, PAGES.length * 4])),
    );
    expect(report.asked).toEqual(report.read);
  });

  it("asks for each page as HTML, as RSC, and as a page segment alone", () => {
    const hows = requestsFor("en", "/betty").map((r) => r.how);
    expect(hows).toEqual(["html", "rsc", "rsc-page-segment", "rsc-prefetch-segment"]);
    expect(PAGES).toEqual([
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
    ]);
  });

  it("allows only the namespaces read by each signed-out console shell", () => {
    expect(allowedNamespacesFor("/login")).toContain("pages");
    expect(allowedNamespacesFor("/login")).not.toContain("layout");
    expect(allowedNamespacesFor("/dashboard")).toContain("layout");
    expect(allowedNamespacesFor("/dashboard")).toContain("ui");
    expect(allowedNamespacesFor("/dashboard")).not.toContain("agents");
    expect(allowedNamespacesFor("/apps")).toContain("ui");
    expect(allowedNamespacesFor("/apps/00000000-0000-0000-0000-000000000000")).toContain("layout");
    expect(allowedNamespacesFor("/onboarding")).toContain("invitations");
    expect(allowedNamespacesFor("/desktop/readiness")).toContain("desktop");
    expect(allowedNamespacesFor("/desktop/readiness")).toContain("start");
    expect(allowedNamespacesFor("/desktop/readiness")).not.toContain("agents");
  });

  it("uses the matching namespace set for each requested route", async () => {
    const catalog = {
      auth: { signIn: "Sign in" },
      betty: { sentence: SENTENCE },
      privateConsole: { sentence: "A private message." },
    };
    const report = await scanResponses(
      "http://x",
      (page) => needlesForPath(page, Object.keys(catalog), catalog),
      server((url) => ({
        body: new URL(url).pathname.endsWith("/login")
          ? '{"messages":{"auth":{}}}'
          : '{"messages":{"privateConsole":{"sentence":"A private message."}}}',
      })),
      { locales: ["en"] },
    );
    expect(report.leaks.some((line) => line.includes("/dashboard"))).toBe(true);
    expect(report.leaks.some((line) => line.includes("/login"))).toBe(false);
  });

  it("keeps gated text needles and exact-key markers for other refused namespaces", () => {
    const catalog = {
      auth: { signIn: "Sign in" },
      betty: { sentence: SENTENCE },
      privateConsole: { sentence: "A private message." },
    };
    const needles = needlesForPath("/dashboard", Object.keys(catalog), catalog);

    expect(needles.texts).toContain(SENTENCE);
    expect(needles.texts).toContain("No approved signal is available.");
    expect(needles.texts).toContain("Synthetic evidence line for layout testing.");
    expect(needles.texts).not.toContain("A private message.");
    expect(needles.quotedTexts).toContain("AI First");
    expect(needles.quotedTexts).toContain("fixture-actor");
    expect(needles.templateFragments).toContain("Draft ");
    expect(needles.templateFragments).toContain("Fixture: ");
    expect(needles.markers.some((marker) => marker.test('{"betty":{'))).toBe(true);
    expect(needles.markers.some((marker) => marker.test('{"privateConsole":{'))).toBe(true);
    expect(needles.markers.some((marker) => marker.test('{"auth":{'))).toBe(false);
  });

  it("sends the layouts' state with a segment request, so only the page is answered", () => {
    const tree = JSON.parse(decodeURIComponent(stateTree("pl", "/betty/account-vision")));
    expect(JSON.stringify(tree)).toContain('["locale","pl","d",null]');
    expect(JSON.stringify(tree)).toContain('"__PAGE__"');
    expect(JSON.stringify(tree)).toContain('"account-vision"');
    expect(decodeURIComponent(stateTree("en", "/login"))).toContain("(auth)");
  });

  it("sends a state header that the server accepts, and that asks for the page to be rendered", () => {
    // The server refuses a header it cannot parse with a 500, before it reaches any page:
    // a scan whose segment requests all fail that way reads nothing and finds nothing.
    for (const path of [
      "/betty",
      "/betty/monthly-perspective",
      "/login",
      "/dashboard",
      "/apps",
      "/apps/00000000-0000-0000-0000-000000000000",
      "/desktop/readiness",
      "/onboarding",
    ]) {
      const state = parseAndValidateFlightRouterState(stateTree("en", path));
      expect(state).toBeDefined();
      expect(decodeURIComponent(stateTree("en", path))).toContain('"__PAGE__",{},null,"refetch"');
    }
    expect(
      decodeURIComponent(stateTree("en", "/apps/00000000-0000-0000-0000-000000000000")),
    ).toContain("(viewer)");
    expect(decodeURIComponent(stateTree("en", "/apps"))).toContain("(dashboard)");
    expect(decodeURIComponent(stateTree("en", "/desktop/readiness"))).not.toContain("(dashboard)");
  });

  const where: [string, (headers: Record<string, string>) => boolean][] = [
    ["HTML", (h) => !h.RSC],
    ["RSC", (h) => h.RSC === "1" && !h["Next-Router-State-Tree"]],
    ["a page segment", (h) => Boolean(h["Next-Router-State-Tree"]) && !h["Next-Router-Prefetch"]],
    ["a prefetched segment", (h) => Boolean(h["Next-Router-Prefetch"])],
  ];
  for (const [name, matches] of where) {
    it(`fails on gated text in ${name}`, async () => {
      const report = await scanResponses(
        "http://x",
        needles,
        server((url, headers) => ({
          robots: noindexed(url),
          body: matches(headers) ? `<p>${SENTENCE}</p>` : "<p>ok</p>",
        })),
        { locales: ["de"] },
      );
      expect(report.leaks.length).toBeGreaterThan(0);
      expect(report.leaks[0]).toContain("de ");
    });
  }

  it("fails on the namespace key in a payload", async () => {
    const report = await scanResponses(
      "http://x",
      needles,
      server((url) => ({ robots: noindexed(url), body: `{"betty":{"a":1}}` })),
      { locales: ["tr"] },
    );
    expect(report.leaks.some((line) => line.includes("namespace key"))).toBe(true);
  });

  it("fails when a locale read nothing, so an empty scan cannot pass", async () => {
    const report = await scanResponses(
      "http://x",
      needles,
      server((url) => ({ robots: noindexed(url), status: 500 })),
      { locales: ["pl"] },
    );
    expect(report.problems).toContain("pl: read 0 pages, need 1");
  });

  it("fails when a request cannot be answered at all", async () => {
    const down: Fetch = async () => {
      throw new Error("refused");
    };
    const report = await scanResponses("http://x", needles, down, { locales: ["en"] });
    expect(report.problems.some((line) => line.includes("no answer"))).toBe(true);
    expect(report.problems).toContain("en: read 0 pages, need 1");
  });

  it("fails when a Betty page's first answer has no noindex header", async () => {
    const report = await scanResponses(
      "http://x",
      needles,
      server(() => ({})),
      {
        locales: ["en"],
      },
    );
    expect(report.problems).toContain("en /betty: first answer has no noindex header");
    expect(report.problems).not.toContain("en /login: first answer has no noindex header");
  });

  it("fails on a first answer that cannot be read for its headers", async () => {
    let calls = 0;
    const flaky: Fetch = async (url, init) => {
      if (init.redirect === "manual" && new URL(url).pathname === "/betty") throw new Error("no");
      calls++;
      return {
        status: 200,
        headers: { get: () => "noindex" },
        text: async () => "ok",
      };
    };
    const report = await scanResponses("http://x", needles, flaky, { locales: ["en"] });
    expect(report.problems).toContain("en /betty: first answer has no noindex header");
    expect(calls).toBeGreaterThan(0);
  });
});
