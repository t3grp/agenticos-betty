import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = resolve(process.cwd(), "src");
const ROUTES = join(SRC, "app/[locale]/(dashboard)/betty");
/** Reads `useRouter` at top level, so `next build` rejects it in a Server Component. */
const CLIENT_ONLY = join(SRC, "lib/locale-navigation.ts");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

function resolveImport(from: string, specifier: string): string | null {
  if (!/^(@\/|\.)/.test(specifier)) return null;
  const base = specifier.startsWith("@/")
    ? join(SRC, specifier.slice(2))
    : resolve(dirname(from), specifier);
  const candidates = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end);
  return candidates.find((path) => existsSync(path) && statSync(path).isFile()) ?? null;
}

/** Files a route pulls in on the server, each with the file that imports it. */
function serverGraph(): Map<string, string> {
  const seen = new Map<string, string>();
  const queue = routeFiles(ROUTES).map((path) => ({ path, from: "route" }));
  for (let next = queue.pop(); next; next = queue.pop()) {
    if (seen.has(next.path) || !/\.tsx?$/.test(next.path)) continue;
    const source = readFileSync(next.path, "utf8");
    if (/^\s*["']use client["']/.test(source)) continue;
    seen.set(next.path, next.from);
    for (const [, specifier] of source.matchAll(
      /^(?:import|export)\s(?!type\b)[^;]*?from\s+["']([^"']+)["']/gm,
    )) {
      const path = resolveImport(next.path, specifier ?? "");
      if (path) queue.push({ path, from: next.path });
    }
  }
  return seen;
}

describe("Betty Server Components", () => {
  it("do not import the client-only navigation module, which would fail the build", () => {
    const graph = serverGraph();
    expect(graph.size).toBeGreaterThan(20);
    expect(graph.get(CLIENT_ONLY)).toBeUndefined();
  });
});
