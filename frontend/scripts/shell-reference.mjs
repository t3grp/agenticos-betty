import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export const REFERENCE_SHA = "93d3354021cd1a8962d073785c47e060c531a733";
export const referenceRoot = path.resolve("node_modules/.cache/betty-reference");
const api = (endpoint) =>
  JSON.parse(execFileSync("gh", ["api", endpoint], { encoding: "utf8", maxBuffer: 20_000_000 }));
let paths;
export function sourceFile(request) {
  paths ??= new Set(
    api(`repos/t3grp/Betty/git/trees/${REFERENCE_SHA}?recursive=1`).tree.map((entry) => entry.path),
  );
  return [
    request,
    `${request}.ts`,
    `${request}.tsx`,
    `${request}/index.ts`,
    `${request}/index.tsx`,
  ].find((candidate) => paths.has(`betty-next/${candidate}`));
}
export function download(request) {
  const relative = sourceFile(request);
  if (!relative) throw new Error(`Missing frozen source: ${request}`);
  const target = path.join(referenceRoot, relative);
  if (!existsSync(target)) {
    const blob = api(`repos/t3grp/Betty/contents/betty-next/${relative}?ref=${REFERENCE_SHA}`);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(blob.content, "base64"));
  }
  return target;
}

// Only data/context boundaries are fixtures. All rendered sidebar UI and CSS are frozen source.
export const boundaryFixtures = {
  "components/betty/shell/command-palette-context":
    "export const useOpenCommandPalette = () => () => {};",
  "components/betty/shell/dashboard-shell-status-context":
    "export const useDashboardShellStatus = () => ({currentUser: undefined});",
  "components/betty/market-research/research-client":
    "export const useResearchResource = () => ({data: undefined});",
  "components/betty/shell/ask-betty-sidebar-entry":
    "export const AskBettySidebarEntry = () => null;",
};

function resolveSource(specifier, importer) {
  if (specifier.startsWith("@/components/base/"))
    return specifier.replace("@/components/base/", "components/boardui/components/base/");
  if (specifier.startsWith("@/components/foundations/"))
    return specifier.replace(
      "@/components/foundations/",
      "components/boardui/components/foundations/",
    );
  if (specifier.startsWith("@/")) return specifier.slice(2);
  if (specifier.startsWith("."))
    return path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));
  return null;
}

export function acquireReference() {
  const visited = new Set();
  function visit(request) {
    if (boundaryFixtures[request]) return;
    const file = download(request);
    if (visited.has(file)) return;
    visited.add(file);
    const relative = path.relative(referenceRoot, file).replaceAll("\\", "/");
    const code = readFileSync(file, "utf8");
    const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
    const imports = ast.statements.filter(
      (statement) =>
        (ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly) ||
        (ts.isExportDeclaration(statement) && !statement.isTypeOnly),
    );
    for (const statement of imports) {
      if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const resolved = resolveSource(statement.moduleSpecifier.text, relative);
      if (resolved && !boundaryFixtures[resolved] && sourceFile(resolved)) visit(resolved);
    }
    for (const match of code.matchAll(/@import\s*["']([^"']+)["']/g)) {
      const resolved = resolveSource(match[1], relative);
      if (resolved && sourceFile(resolved)) visit(resolved);
    }
  }
  for (const request of [
    "components/betty/shell/dashboard-sidebar.tsx",
    "components/pro/workspace/workspace.tsx",
    "components/betty/shell/precision-workspace.module.css",
    "app/globals.css",
  ])
    visit(request);
  return [...visited];
}

export function referencePlugin() {
  return {
    name: "frozen-betty-reference",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer?.replaceAll("\\", "/").startsWith(referenceRoot.replaceAll("\\", "/"))) return;
      const relative = path.relative(referenceRoot, importer).replaceAll("\\", "/");
      const resolved = resolveSource(source, relative);
      if (!resolved) return;
      if (boundaryFixtures[resolved]) return `\0fixture:${resolved}`;
      const file = sourceFile(resolved);
      if (file) return path.join(referenceRoot, file);
    },
    load(id) {
      if (id.startsWith("\0fixture:")) return boundaryFixtures[id.slice(9)];
    },
    transform(code, id) {
      if (
        id.replaceAll("\\", "/").split("?")[0].endsWith("/components/betty/data/dashboard-nav.ts")
      ) {
        return (
          code +
          '\nfor (const section of NAV_RAIL_SECTIONS) for (const entry of section.entries) entry.disabled = !new Set(["m1", "m2", "m3", "m4", "m5", "m6", "m7"]).has(entry.id);'
        );
      }
    },
  };
}
