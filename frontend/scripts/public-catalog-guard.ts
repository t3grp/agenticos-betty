/**
 * What a signed-out visitor can read in the browser (#205).
 *
 * Two holes sent the whole message catalog to anybody who asked. The root layout
 * handed `getMessages()` to the client provider, so every page - `/login` included -
 * carried every namespace in its HTML. And browser code imported `@/i18n`, which
 * imports `messages/en.json`, so a public `/_next/static` script held the English
 * catalog as well. This module reads source (imports, directives, translator calls)
 * for the guard in `public-catalog-guard.test.ts`; it runs no app code.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";

import ts from "typescript";

export interface ModuleFacts {
  /** Every module this file can pull in: static, re-export, side-effect, require and import(). */
  specifiers: string[];
  /**
   * The same modules with what is taken from them. `names` is null when everything
   * may be used (a namespace import, `export *`, a side-effect import, `import()`).
   * `reexport` marks `export { a } from "./x"`, which a bundler keeps only for the
   * names somebody asks for.
   */
  edges: { specifier: string; names: string[] | null; reexport: boolean; exported?: string[] }[];
  /** `import(...)` whose argument is not a plain string, which a scan cannot follow. */
  computed: string[];
  /** Top-level `"use client"`. */
  useClient: boolean;
  /** Namespaces named in `useTranslations("x")` / `getTranslations("x")`, first segment only. */
  namespaces: string[];
  /** A translator opened with no namespace, whose keys cannot be traced. */
  unscoped: boolean;
}

const EXTENSIONS = [".ts", ".tsx"];

/** Read one file the way a bundler would see its dependencies. Type-only imports are erased. */
export function factsOf(text: string, fileName = "file.tsx"): ModuleFacts {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const facts: ModuleFacts = {
    specifiers: [],
    edges: [],
    computed: [],
    useClient: false,
    namespaces: [],
    unscoped: false,
  };

  for (const statement of source.statements) {
    if (
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression) &&
      statement.expression.text === "use client"
    ) {
      facts.useClient = true;
    }
  }

  const stringArg = (node: ts.Expression | undefined): string | null =>
    node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ? node.text
      : null;

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        facts.specifiers.push(node.moduleSpecifier.text);
        const clause = node.importClause;
        let names: string[] | null = null;
        if (clause) {
          const bindings = clause.namedBindings;
          if (!bindings || ts.isNamedImports(bindings)) {
            names = [];
            if (clause.name) names.push("default");
            if (bindings) {
              for (const el of bindings.elements) {
                if (!el.isTypeOnly) names.push((el.propertyName ?? el.name).text);
              }
            }
          }
        }
        facts.edges.push({ specifier: node.moduleSpecifier.text, names, reexport: false });
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      if (!node.isTypeOnly) {
        facts.specifiers.push(node.moduleSpecifier.text);
        const clause = node.exportClause;
        const named = clause && ts.isNamedExports(clause) ? clause : null;
        facts.edges.push({
          specifier: node.moduleSpecifier.text,
          names: named
            ? named.elements
                .filter((el) => !el.isTypeOnly)
                .map((el) => (el.propertyName ?? el.name).text)
            : null,
          exported: named
            ? named.elements.filter((el) => !el.isTypeOnly).map((el) => el.name.text)
            : undefined,
          reexport: true,
        });
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : "";
      if (callee.kind === ts.SyntaxKind.ImportKeyword || name === "require") {
        const spec = stringArg(node.arguments[0]);
        if (spec === null) facts.computed.push(node.arguments[0]?.getText(source) ?? "");
        else {
          facts.specifiers.push(spec);
          facts.edges.push({ specifier: spec, names: null, reexport: false });
        }
      } else if (name === "useTranslations" || name === "getTranslations") {
        const arg = node.arguments[0];
        let namespace = stringArg(arg);
        if (arg && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (ts.isPropertyAssignment(prop) && prop.name.getText(source) === "namespace") {
              namespace = stringArg(prop.initializer);
            }
          }
        }
        if (namespace === null) facts.unscoped = true;
        else facts.namespaces.push(namespace.split(".")[0] ?? namespace);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  facts.namespaces = [...new Set(facts.namespaces)].sort();
  return facts;
}

/** The file a local specifier names, or null for a package or a path that points at nothing. */
export function resolveSpecifier(from: string, specifier: string, srcRoot: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = join(srcRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
  else return null;
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => base + extension),
    ...EXTENSIONS.map((extension) => join(base, `index${extension}`)),
  ];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

/** Every source file under a directory, tests and type declarations aside. */
export function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.(ts|tsx)$|\.d\.ts$/.test(entry.name)
    ) {
      found.push(path);
    }
  }
  return found;
}

export interface Rules {
  srcRoot: string;
  /** Files browser code must not reach, as paths under `srcRoot` (`i18n.ts`). */
  forbiddenFiles: string[];
  /** Specifiers browser code must not name, matched as a whole (`next-intl/server`) or a pattern. */
  forbiddenSpecifiers: RegExp[];
  /** `import()` calls with a computed path that are known not to reach the catalog: `file|argument`. */
  allowComputed?: { file: string; arg: string }[];
}

export interface ClosureReport {
  /** Browser-reachable files, relative to `srcRoot`. */
  files: string[];
  /** A path from a client file to the forbidden thing: `a.tsx -> b.ts -> i18n.ts`. */
  violations: string[];
  /** Computed imports a scan cannot follow, and nobody has vouched for. */
  computedImports: string[];
}

/**
 * Walk everything a browser can load: each `"use client"` file and, from it, every
 * module it imports, however deep. A server component imported from a client file
 * is browser code too (the bundler pulls it in), so the walk does not stop at one.
 */
export function scanBrowserClosure(files: string[], rules: Rules): ClosureReport {
  const rel = (path: string) => relative(rules.srcRoot, path).split(sep).join("/");
  const factsFor = new Map<string, ModuleFacts>();
  const read = (path: string): ModuleFacts => {
    let facts = factsFor.get(path);
    if (!facts) {
      facts = factsOf(readFileSync(path, "utf8"), path);
      factsFor.set(path, facts);
    }
    return facts;
  };

  const entries = files.filter((path) => read(path).useClient);
  const parent = new Map<string, string | null>();
  const queue: string[] = [];
  for (const entry of entries) {
    if (!parent.has(entry)) {
      parent.set(entry, null);
      queue.push(entry);
    }
  }
  const violations: string[] = [];
  const computedImports: string[] = [];
  const forbidden = new Set(rules.forbiddenFiles.map((f) => normalize(join(rules.srcRoot, f))));
  const allowed = rules.allowComputed ?? [];

  const chain = (path: string): string => {
    const names: string[] = [];
    for (let at: string | null | undefined = path; at; at = parent.get(at)) names.unshift(rel(at));
    return names.join(" -> ");
  };

  while (queue.length > 0) {
    const path = queue.shift() as string;
    const facts = read(path);
    for (const arg of facts.computed) {
      if (!allowed.some((a) => a.file === rel(path) && a.arg === arg)) {
        computedImports.push(`${rel(path)}: import(${arg})`);
      }
    }
    for (const specifier of facts.specifiers) {
      if (rules.forbiddenSpecifiers.some((pattern) => pattern.test(specifier))) {
        violations.push(`${chain(path)} -> "${specifier}"`);
        continue;
      }
      const target = resolveSpecifier(path, specifier, rules.srcRoot);
      if (!target) continue;
      if (forbidden.has(normalize(target))) {
        violations.push(`${chain(path)} -> ${rel(target)}`);
        continue;
      }
      if (!parent.has(target)) {
        parent.set(target, path);
        queue.push(target);
      }
    }
  }

  return {
    files: [...parent.keys()].map(rel).sort(),
    violations: violations.sort(),
    computedImports,
  };
}

export interface NamespaceReport {
  /** Namespace -> files that read it, relative to `srcRoot`. */
  namespaces: Map<string, string[]>;
  /** Files that open a translator with no namespace, so their keys cannot be traced. */
  unscoped: string[];
  files: number;
}

/**
 * Which message namespaces the code a page pulls in can read.
 *
 * Follows only what is used: `import { A } from "@/components/ui"` takes the file
 * `A` comes from, not the other fifty a barrel re-exports, which is the difference
 * between 400 files and the dozen a page really renders. A file that is reached is
 * read whole, since a bundler keeps the whole module.
 */
export function reachableNamespaces(entries: string[], srcRoot: string): NamespaceReport {
  const rel = (path: string) => relative(srcRoot, path).split(sep).join("/");
  const factsFor = new Map<string, ModuleFacts>();
  const read = (path: string): ModuleFacts => {
    let facts = factsFor.get(path);
    if (!facts) {
      facts = factsOf(readFileSync(path, "utf8"), path);
      factsFor.set(path, facts);
    }
    return facts;
  };

  /** null means every name is wanted. */
  const wanted = new Map<string, Set<string> | null>();
  const queue: [string, Set<string> | null][] = entries.map((entry) => [entry, null]);
  const namespaces = new Map<string, string[]>();
  const unscoped: string[] = [];
  const first = new Set<string>();

  while (queue.length > 0) {
    const [path, names] = queue.shift() as [string, Set<string> | null];
    const before = wanted.get(path);
    const seen = wanted.has(path);
    let changed = !seen;
    let next: Set<string> | null;
    if (names === null || before === null) {
      next = null;
      changed = changed || before !== null;
    } else {
      next = new Set(before ?? []);
      for (const name of names) {
        if (!next.has(name)) {
          next.add(name);
          changed = true;
        }
      }
    }
    if (!changed) continue;
    wanted.set(path, next);

    const facts = read(path);
    if (!first.has(path)) {
      first.add(path);
      for (const ns of facts.namespaces)
        namespaces.set(ns, [...(namespaces.get(ns) ?? []), rel(path)]);
      if (facts.unscoped) unscoped.push(rel(path));
    }
    for (const edge of facts.edges) {
      const target = resolveSpecifier(path, edge.specifier, srcRoot);
      if (!target) continue;
      if (!edge.reexport) {
        queue.push([target, edge.names === null ? null : new Set(edge.names)]);
      } else if (next === null || edge.names === null) {
        queue.push([target, null]);
      } else {
        const exported = edge.exported ?? [];
        const pick = edge.names.filter((_, i) => next.has(exported[i] ?? ""));
        if (pick.length > 0) queue.push([target, new Set(pick)]);
      }
    }
  }

  return {
    namespaces: new Map([...namespaces].sort(([a], [b]) => a.localeCompare(b))),
    unscoped: unscoped.sort(),
    files: first.size,
  };
}

/**
 * `<NextIntlClientProvider>` elements that would send the whole catalog.
 *
 * Left without `messages`, the provider calls `getMessages()` itself and sends every
 * namespace; given `getMessages()` directly it does the same. Both read fine in a
 * review, so each is reported with its line.
 */
export function wholeCatalogProviders(text: string, fileName = "file.tsx"): string[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === "NextIntlClientProvider"
    ) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const messages = node.attributes.properties.find(
        (prop): prop is ts.JsxAttribute =>
          ts.isJsxAttribute(prop) && prop.name.getText(source) === "messages",
      );
      const value = messages?.initializer;
      let expression = value && ts.isJsxExpression(value) ? value.expression : undefined;
      if (expression && ts.isAwaitExpression(expression)) expression = expression.expression;
      if (!messages) found.push(`line ${line}: no messages prop`);
      else if (
        expression &&
        ts.isCallExpression(expression) &&
        expression.expression.getText(source) === "getMessages"
      ) {
        found.push(`line ${line}: messages is getMessages()`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * Gated sentences written into source as text: a string, a template part or JSX text.
 *
 * What a client file says reaches `.next/static` as written, so a component that
 * holds a gated sentence in its own code hands it to everyone, however carefully the
 * catalog is kept back. The build scan finds it after a build; this finds it in the
 * source, naming the line, so the cause is named too. Whitespace is collapsed first,
 * because the compiler does: JSX text wrapped over three lines is one sentence in
 * the chunk. Only text that contains a needle counts, and a needle is a sentence
 * no other namespace says (see `needlesFor`).
 *
 * A plain label that the catalog also holds (a tab called "Executive Summary") may
 * stay when a person has said so: `gated-text-exempt: <reason>` on its line or the
 * line above, with a reason of at least three words that does not open on a
 * placeholder ("todo", "reason", "n/a"). It is the same bargain as `i18n-exempt`, and the PR
 * lists each one.
 */
export const GATED_TEXT_EXEMPT =
  /gated-text-exempt:\s*(?!(?:todo|tbd|fixme|xxx+|n\/a|none|reason|placeholder|because|test|temp|ignore|ok)\b)\S+(?:\s+\S+){2,}/i;
export function gatedTextInSource(
  text: string,
  fileName: string,
  needles: readonly string[],
): string[] {
  const collapse = (value: string) => value.replace(/\s+/g, " ").trim();
  const wanted = needles.map(collapse);
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      const value = collapse(node.text);
      if (value.length >= 16 && wanted.some((needle) => value.includes(needle))) {
        const at = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
        const lines = text.split("\n");
        const said = [lines[at - 1], lines[at]].some((line) => GATED_TEXT_EXEMPT.test(line ?? ""));
        if (!said) found.push(`line ${at + 1}: text of ${value.length} characters`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The loaders that return Betty data or text, which a page may call only after its gate. */
export const GATED_LOADERS = [
  "loadHeldCopy",
  "loadAccountVisionRows",
  "getGatedMessages",
  "fetchBettyJobsResearchData",
] as const;

/**
 * The gated loaders a Betty page or layout calls without `await enforceBetty()` in the
 * same function above the call. Reads the text of the file: the gate is the first thing
 * a function awaits, so a call with no gate before it, or with the end of a function (or
 * another function, such as the metadata's own gate) between the two, is a way round it.
 */
export function loadersBeforeGate(source: string): string[] {
  const gates = [...source.matchAll(/await enforceBetty\(\)/g)].map((m) => m.index ?? 0);
  return GATED_LOADERS.filter((name) =>
    [...source.matchAll(new RegExp(`\\b${name}\\(`, "g"))].some((call) => {
      const at = call.index ?? 0;
      const gate = gates.filter((g) => g < at).pop();
      return gate === undefined || /\bfunction\b|^\}/m.test(source.slice(gate, at));
    }),
  );
}
