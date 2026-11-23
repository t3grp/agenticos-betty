import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import messages from "../../../../messages/en.json";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";

// The technical view names real script files, database tables and API loaders. The labels and
// table notes for them live in ./data-flow-technical.json and the script patterns in
// ./data-flow-catalog.ts; both are imported only by the server loader, which attaches them to the
// page only when BETTY_DATA_FLOW_TECHNICAL is true. These tests keep them out of what every
// signed-in page loads: the English message bundle and the client component graph.

const graph = graphData as DataFlowGraph;
const SRC = resolve(__dirname, "../../..");
const SERVER_ONLY = [
  "lib/betty/server/",
  "lib/betty/data-flow-graph.json",
  "lib/betty/data-flow-graph",
];

const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(strings)
      : [];
const keys = (value: unknown): string[] =>
  value && typeof value === "object"
    ? Object.entries(value).flatMap(([key, child]) => [key, ...keys(child)])
    : [];

const scriptNames = [
  ...new Set([
    ...graph.writers.map((w) => basename(w.file)),
    ...graph.loaders.map((l) => basename(l.file)),
    ...graph.modules.flatMap((m) => m.components.map((c) => basename(c.file))),
  ]),
];
const tableNames = graph.tables.map((t) => t.name).filter((name) => name.includes("_"));

describe("the English message bundle", () => {
  const bundle = JSON.stringify(messages);

  it("holds no script, loader or component file name from the scanned graph", () => {
    expect(scriptNames.length).toBeGreaterThan(100);
    for (const name of scriptNames)
      expect(bundle.includes(name), `en.json holds ${name}`).toBe(false);
  });

  it("holds no database table name, as a key or in text", () => {
    expect(tableNames.length).toBeGreaterThan(50);
    const dataFlow = messages.betty.dataFlow;
    for (const table of tableNames) {
      expect(strings(dataFlow).join("\n").includes(table), `text holds ${table}`).toBe(false);
      expect(keys(dataFlow).includes(table), `key ${table}`).toBe(false);
    }
  });

  it("has no data-flow value or key that looks like a path or a file name", () => {
    const pathLike =
      /(^|[\s(])(scripts|src|lib|app|components|db|migrations|ingestion|intake)\/[\w./-]+|\/api\/|\b[\w-]+\.(tsx?|jsx?|mjs|cjs|py|sql|json|sh|yml|yaml)\b/;
    for (const text of strings(messages.betty.dataFlow))
      expect(text, `path-like text: ${text}`).not.toMatch(pathLike);
    for (const key of keys(messages.betty.dataFlow))
      expect(key, `path-like key: ${key}`).not.toMatch(/^(c|w|l|t|m)_[a-z0-9]+_[a-z0-9_]{6,}$/);
  });

  it("has no technical node label namespace any more", () => {
    expect(messages.betty.dataFlow).not.toHaveProperty("technicalNodes");
    for (const topic of Object.values(messages.betty.dataFlow.topics))
      expect(topic).not.toHaveProperty("tables");
  });
});

function resolveImport(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.json`,
    join(base, "index.ts"),
  ])
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map((m) => m[1]!);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const dataFlowDir = join(SRC, "components/betty/data-flow");
const isTest = (file: string) => /\.test\.tsx?$/.test(file);
const clientEntries = walk(dataFlowDir).filter(
  (file) =>
    /\.tsx?$/.test(file) && !isTest(file) && /^["']use client["']/.test(readFileSync(file, "utf8")),
);

/** Every file a client component can pull into the browser, within this feature's own code. */
function clientClosure(): string[] {
  const seen = new Set<string>();
  const queue = [...clientEntries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    for (const spec of importsOf(file)) {
      const target = resolveImport(file, spec);
      if (target && (target.startsWith(dataFlowDir) || target.startsWith(join(SRC, "lib/betty"))))
        queue.push(target);
    }
  }
  return [...seen];
}

describe("the client component graph of the data-flow page", () => {
  const closure = clientClosure();
  const rel = (file: string) => file.slice(SRC.length + 1);

  it("finds the client components and what they import", () => {
    expect(clientEntries.map(rel)).toContain("components/betty/data-flow/data-flow-views.tsx");
    expect(closure.map(rel)).toContain("components/betty/data-flow/business-catalog.ts");
  });

  it("never imports the server loader, the technical copy, the script catalog or the graph", () => {
    for (const file of closure)
      for (const spec of importsOf(file)) {
        const target = resolveImport(file, spec);
        const where = target ? rel(target) : spec;
        for (const serverOnly of SERVER_ONLY)
          expect(where, `${rel(file)} imports ${spec}`).not.toContain(serverOnly);
      }
  });

  it("holds no script file name or table name from the scanned graph", () => {
    for (const file of closure.filter((f) => /\.tsx?$/.test(f))) {
      const text = readFileSync(file, "utf8");
      for (const name of scriptNames)
        expect(text.includes(name), `${rel(file)} holds ${name}`).toBe(false);
      for (const table of tableNames)
        expect(new RegExp(`["'\`]${table}["'\`]`).test(text), `${rel(file)} holds ${table}`).toBe(
          false,
        );
    }
  });
});
