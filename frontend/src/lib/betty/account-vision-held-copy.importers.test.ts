import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");

/**
 * Files allowed to import the held-copy loader or its rows JSON: the loader itself, the
 * server pages of the Betty module, and tests. Everything else gets the copy as a prop.
 */
const ALLOWED_IMPORTERS: ReadonlyArray<RegExp> = [
  /^lib\/betty\/account-vision-held-copy\.ts$/,
  /^app\/\[locale\]\/\(dashboard\)\/betty\/.+\/page\.tsx$/,
  /\.test\.tsx?$/,
];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const IMPORT_OF_HELD_COPY = /from\s+["'][^"']*account-vision-held-copy(?:\.rows\.json)?["']/;
const PRIVATE_RUNTIME_IMPORT = /from\s+["'][^"']*private-runtime["']/;
const TYPE_ONLY = /import\s+type\s/;

function offenders(files: Array<[string, string]>): string[] {
  return files
    .filter(([rel]) => !ALLOWED_IMPORTERS.some((re) => re.test(rel)))
    .filter(([, text]) =>
      text
        .split(/;\s*\n|\n(?=import )/)
        .some((stmt) => IMPORT_OF_HELD_COPY.test(stmt) && !TYPE_ONLY.test(stmt)),
    )
    .map(([rel]) => rel);
}

const files: Array<[string, string]> = walk(SRC)
  .filter((file) => /\.(ts|tsx)$/.test(file))
  .map((file) => [path.relative(SRC, file).split(path.sep).join("/"), readFileSync(file, "utf8")]);

describe("held-copy importers", () => {
  it("lets only the loader, server pages and tests import the held-copy loader", () => {
    expect(offenders(files)).toEqual([]);
  });

  it("loads private copy through the server-only runtime boundary, not a packaged rows file", () => {
    const loader = files.find(([rel]) => rel === "lib/betty/account-vision-held-copy.ts")?.[1] ?? "";
    const runtime = files.find(([rel]) => rel === "lib/betty/private-runtime.ts")?.[1] ?? "";
    expect(loader).toMatch(PRIVATE_RUNTIME_IMPORT);
    expect(runtime).toMatch(/^import\s+["']server-only["'];/m);
    expect(loader).not.toMatch(/account-vision-held-copy\.rows(?:\.json)?/);
    expect(files.filter(([, text]) => /account-vision-held-copy\.rows(?:\.json)?["']/.test(text))).toEqual([]);
  });

  it("sees the pages that load the copy, so the walk is not empty", () => {
    const pages = files
      .filter(([rel, text]) => /\/page\.tsx$/.test(rel) && /loadHeldCopy/.test(text))
      .map(([rel]) => rel);
    expect(pages.length).toBeGreaterThanOrEqual(3);
  });

  it("flags a component that imports the loader as a value", () => {
    const bad: Array<[string, string]> = [
      [
        "components/x.tsx",
        'import { loadHeldCopy } from "@/lib/betty/account-vision-held-copy";\n',
      ],
    ];
    expect(offenders(bad)).toEqual(["components/x.tsx"]);
  });

  it("accepts a type-only import in a component", () => {
    const ok: Array<[string, string]> = [
      [
        "components/x.tsx",
        'import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";\n',
      ],
    ];
    expect(offenders(ok)).toEqual([]);
  });
});
