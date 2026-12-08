import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Server-rendered Betty components must not import from
 * `@/lib/locale-navigation`.
 *
 * That module imports `next/navigation`'s `useRouter` at top level since the
 * 1.111.0 `useRouter` rewrite, so a Server Component importing anything from
 * it fails `next build` ("importing a module that depends on `useRouter` into
 * a React Server Component module") - which is what failed the 1.111.0
 * images build (run 47871893266). Both components below are rendered by
 * server pages, so they take their `Link` straight from next-intl on the
 * same routing config instead. If a third component joins them, it belongs
 * in this list.
 */
const SERVER_RENDERED = ["betty-help.tsx", "betty-account-vision.tsx"];
/** The import form, not the bare module path: the comment above each fix names it. */
const FORBIDDEN_IMPORT = /from ["']@\/lib\/locale-navigation["']/;

describe("server-rendered Betty components", () => {
  it("do not import from the client-only locale navigation module", () => {
    const offenders = SERVER_RENDERED.filter((file) =>
      FORBIDDEN_IMPORT.test(readFileSync(join(import.meta.dirname, file), "utf8")),
    );

    expect(offenders).toEqual([]);
  });
});
