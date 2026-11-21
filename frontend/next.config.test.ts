import { describe, expect, it, vi } from "vitest";

import { nextConfig } from "./next.config";
import { locales } from "./src/lib/locales";

it("uses the same public build identity after config reloads in build workers", async () => {
  const buildId = await nextConfig.generateBuildId?.();
  expect(buildId).toBeTruthy();
  expect(buildId).toBe(process.env.NEXT_PUBLIC_APP_BUILD_ID);

  vi.resetModules();
  const reloaded = await import("./next.config");
  expect(await reloaded.nextConfig.generateBuildId?.()).toBe(buildId);
});

describe("email font response headers", () => {
  it("allows cross-origin font loads only on the public email font path", async () => {
    const rules = await nextConfig.headers?.();
    const emailFontRule = rules?.find((rule) => rule.source === "/fonts/email/:path*");

    expect(emailFontRule?.headers).toEqual([{ key: "Access-Control-Allow-Origin", value: "*" }]);
    expect(
      rules
        ?.filter((rule) => rule.source !== "/fonts/email/:path*")
        .flatMap((rule) => rule.headers)
        .some((header) => header.key.toLowerCase() === "access-control-allow-origin"),
    ).toBe(false);
  });
});

describe("workforce strategy redirects", () => {
  it("sends the old tabs to Insights to be tested, then everything else to Account Vision", async () => {
    const redirects = await nextConfig.redirects?.();
    const plain = redirects?.filter((redirect) => redirect.source === "/betty/workforce-strategy");

    expect(plain).toEqual([
      {
        source: "/betty/workforce-strategy",
        destination: "/betty/insights-to-be-tested",
        has: [{ type: "query", key: "tab", value: "summary" }],
        permanent: false,
      },
      {
        source: "/betty/workforce-strategy",
        destination: "/betty/insights-to-be-tested",
        has: [{ type: "query", key: "tab", value: "early-insights" }],
        permanent: false,
      },
      {
        source: "/betty/workforce-strategy",
        destination: "/betty/account-vision",
        permanent: false,
      },
    ]);
  });

  it("keeps the locale-prefixed variants in the same order, with the same conditions", async () => {
    const source = `/:locale(${locales.join("|")})/betty/workforce-strategy`;
    const redirects = await nextConfig.redirects?.();
    const localized = redirects?.filter((redirect) => redirect.source === source);

    expect(localized).toEqual([
      {
        source,
        destination: "/:locale/betty/insights-to-be-tested",
        has: [{ type: "query", key: "tab", value: "summary" }],
        permanent: false,
      },
      {
        source,
        destination: "/:locale/betty/insights-to-be-tested",
        has: [{ type: "query", key: "tab", value: "early-insights" }],
        permanent: false,
      },
      {
        source,
        destination: "/:locale/betty/account-vision",
        permanent: false,
      },
    ]);
  });
});
