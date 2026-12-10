// Test helpers for the data-flow leak guards. Nothing at runtime imports this file.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Messages } from "@/lib/merge-messages";

export interface MessageEntry {
  /** Dotted path of the message. */
  path: string;
  /** Every key on the way to it, outermost first. */
  keys: string[];
  text: string;
}

/** Every string message in a catalog, with the keys that lead to it. */
export function messageEntries(catalog: Messages, trail: string[] = []): MessageEntry[] {
  return Object.entries(catalog).flatMap(([key, value]) =>
    typeof value === "string"
      ? [{ path: [...trail, key].join("."), keys: [...trail, key], text: value }]
      : messageEntries(value, [...trail, key]),
  );
}

/** A key read as words: `awsServer` is "aws" and "server", `built-in` is "built" and "in". */
export function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

export interface MessageRules {
  /** Only messages whose path starts with these keys; default is every message. */
  under?: string[];
  /** A message value that matches is a leak. */
  value?: RegExp;
  /** A key whose word matches is a leak. Anchor it: it is tried against one word. */
  keyWord?: RegExp;
  /** A key that matches as a whole, such as a file name used as a key, is a leak. */
  key?: RegExp;
}

// i18n-exempt: test failure output naming a message path, never rendered
const leak = (path: string, what: string) => `${path} (${what})`;

/** Paths of the messages that break a rule; paths only, so a failure never prints the leak. */
export function leakyMessagePaths(catalog: Messages, rules: MessageRules): string[] {
  const under = rules.under ?? [];
  const leaks = new Set<string>();
  for (const entry of messageEntries(catalog)) {
    if (!under.every((key, i) => entry.keys[i] === key)) continue;
    if (rules.value?.test(entry.text)) leaks.add(leak(entry.path, "value"));
    if (rules.key) {
      const bad = entry.keys.slice(under.length).find((k) => rules.key!.test(k));
      if (bad) leaks.add(leak(entry.path, "key " + bad));
    }
    if (rules.keyWord) {
      const bad = entry.keys
        .slice(under.length)
        .find((k) => keyWords(k).some((w) => rules.keyWord!.test(w)));
      if (bad) leaks.add(leak(entry.path, "key " + bad));
    }
  }
  return [...leaks];
}

const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".json"];

/** Where a local import points, or null for a package. A directory resolves to its index file. */
export function resolveLocal(from: string, specifier: string, srcRoot: string): string | null {
  const base = specifier.startsWith("@/")
    ? join(srcRoot, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  for (const ext of EXTENSIONS.slice(1)) {
    const file = join(base, `index${ext}`);
    if (existsSync(file)) return file;
  }
  return null;
}

const TYPE_ONLY = /\b(?:import|export)\s+type\b[^;]*?\bfrom\s+["'][^"']+["']/g;
const STATIC =
  /\b(?:import|export)\b[^;"'`]*?\bfrom\s+["']([^"']+)["']|\bimport\s+["']([^"']+)["']/g;
const REQUIRE = /\brequire\(\s*["']([^"']+)["']\s*\)/g;
const DYNAMIC = /\bimport\(\s*([^)]*?)\s*\)/g;

export interface Imports {
  /** Local-looking and package specifiers the code can load at runtime, dynamic ones included. */
  specifiers: string[];
  /** `import(...)` whose argument is not a plain string, so nothing can follow it. */
  computed: string[];
}

/** What a file can load at runtime. Type-only imports are erased by the compiler and ignored. */
export function importsIn(text: string): Imports {
  const code = text.replace(TYPE_ONLY, "");
  const specifiers = [
    ...[...code.matchAll(STATIC)].map((m) => m[1] ?? m[2]!),
    ...[...code.matchAll(REQUIRE)].map((m) => m[1]!),
  ];
  const computed: string[] = [];
  for (const m of code.matchAll(DYNAMIC)) {
    const arg = m[1]!;
    const literal = /^(["'`])([^"'`$\\]*)\1$/.exec(arg);
    if (literal) specifiers.push(literal[2]!);
    else computed.push(arg);
  }
  return { specifiers, computed };
}

export interface ClosureRules {
  srcRoot: string;
  /** Paths relative to `srcRoot` that the browser must never load. */
  serverOnly: string[];
  /** Text no browser-loadable file may hold. */
  forbidden: RegExp[];
  /**
   * Computed `import(...)` calls that are known and checked another way, one per file and exact
   * argument. Any other computed import is reported, because nothing can follow it.
   */
  allowComputed?: Array<{ file: string; arg: string }>;
}

export interface ClosureReport {
  files: string[];
  serverImports: string[];
  computedImports: string[];
  textHits: string[];
  /** Entries of `allowComputed` that matched, so a test can tell when one has gone stale. */
  allowedUsed: string[];
}

/** Everything the entries can load in the browser: every local file, shared directories included. */
export function scanClientClosure(entries: string[], rules: ClosureRules): ClosureReport {
  const rel = (file: string) => relative(rules.srcRoot, file);
  const seen = new Set<string>();
  const report: ClosureReport = {
    files: [],
    serverImports: [],
    computedImports: [],
    textHits: [],
    allowedUsed: [],
  };
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (rules.serverOnly.some((serverOnly) => rel(file).startsWith(serverOnly))) {
      report.serverImports.push(rel(file));
      continue;
    }
    report.files.push(rel(file));
    if (!/\.(tsx?|mts|jsx?|mjs)$/.test(file)) continue;
    const text = readFileSync(file, "utf8");
    for (const pattern of rules.forbidden)
      if (pattern.test(text)) report.textHits.push(`${rel(file)}: ${pattern.source.slice(0, 40)}`);
    const { specifiers, computed } = importsIn(text);
    for (const arg of computed) {
      const allowed = rules.allowComputed?.find((a) => a.file === rel(file) && a.arg === arg);
      if (allowed) report.allowedUsed.push(`${allowed.file}: import(${allowed.arg})`);
      else report.computedImports.push(`${rel(file)}: import(${arg})`);
    }
    for (const spec of specifiers) {
      const target = resolveLocal(file, spec, rules.srcRoot);
      if (target) queue.push(target);
    }
  }
  report.files.sort();
  return report;
}
