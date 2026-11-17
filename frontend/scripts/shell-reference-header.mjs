import path from "node:path";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { download, sourceFile, referenceRoot, REFERENCE_SHA } from "./shell-reference.mjs";

const PROFILE_REQUEST = "components/betty/shell/dashboard-shell.tsx";
const PROFILE_ID = "\0frozen-header-profile";
const BOUNDARY_PREFIX = "\0frozen-header-boundary:";

/** Data/context/network fixtures only. Source Header, controls, menu, bell and rendered children stay intact. */
export const headerBoundaryFixtures = {
  "components/betty/shell/betty-toasts":
    "export const useBettyToast = () => ({ track: async (task) => task() });",
  "components/betty/shell/use-activity-feed":
    "const noop = () => {}; export const useActivityFeed = () => ({state:{status:'failed'},retry:async()=>{},refreshIfStale:noop});",
  "components/betty/shell/use-mine-activity-toasts":
    "export const useMineActivityToasts = () => {};",
  "components/betty/shell/use-notification-read-state":
    "const readIds = new Set(); const noop = () => {}; export const notificationUserKey = (id) => id; export const useNotificationReadState = () => ({readIds,markRead:noop,ready:true});",
  "lib/betty/whats-new-recent.json": "[]",
  "lib/betty/hooks/use-library":
    "export class ApiError extends Error {} export async function saveArtifact(){throw new Error('Saving to Library is not available in BettyOS.');}",
  "components/betty/exports/download-export":
    "export async function downloadExport(){throw new Error('Export is not available in BettyOS.');}",
};

function sourceRequest(specifier, importer) {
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

function identifiers(node) {
  const names = new Set();
  function visit(child) {
    if (ts.isIdentifier(child)) names.add(child.text);
    ts.forEachChild(child, visit);
  }
  visit(node);
  return names;
}

/** Extract original top-level declarations and their local closure; never reconstruct their JSX. */
export function extractProfileModule() {
  const file = download(PROFILE_REQUEST);
  const code = readFileSync(file, "utf8");
  const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map();
  for (const node of ast.statements) {
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name
    )
      declarations.set(node.name.text, node);
    if (ts.isVariableStatement(node))
      for (const declaration of node.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) declarations.set(declaration.name.text, node);
  }
  const selected = new Set();
  const usedNames = new Set();
  function select(name) {
    const node = declarations.get(name);
    if (!node || selected.has(node)) return;
    selected.add(node);
    for (const identifier of identifiers(node)) {
      usedNames.add(identifier);
      if (identifier !== name) select(identifier);
    }
  }
  select("DashboardProfileMenu");
  if (!selected.size)
    throw new Error(`Frozen ${REFERENCE_SHA} has no DashboardProfileMenu declaration`);
  const printer = ts.createPrinter();
  const imports = [];
  for (const node of ast.statements) {
    if (!ts.isImportDeclaration(node) || !node.importClause || node.importClause.isTypeOnly)
      continue;
    const clause = node.importClause;
    const defaultName = clause.name && usedNames.has(clause.name.text) ? clause.name : undefined;
    let named;
    if (
      clause.namedBindings &&
      ts.isNamespaceImport(clause.namedBindings) &&
      usedNames.has(clause.namedBindings.name.text)
    )
      named = clause.namedBindings;
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      const elements = clause.namedBindings.elements.filter(
        (binding) => !binding.isTypeOnly && usedNames.has(binding.name.text),
      );
      if (elements.length) named = ts.factory.updateNamedImports(clause.namedBindings, elements);
    }
    if (!defaultName && !named) continue;
    const kept = ts.factory.updateImportDeclaration(
      node,
      node.modifiers,
      ts.factory.updateImportClause(clause, false, defaultName, named),
      node.moduleSpecifier,
      node.attributes,
    );
    imports.push(printer.printNode(ts.EmitHint.Unspecified, kept, ast));
  }
  const exports = ast.statements.filter(
    (node) =>
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "./scope-filters",
  );
  if (exports.length !== 1) throw new Error("Frozen scope-filter re-export changed");
  return [
    '"use client";',
    ...imports,
    ...exports.map((node) => node.getText(ast)),
    ...ast.statements.filter((node) => selected.has(node)).map((node) => node.getFullText(ast)),
  ].join("\n");
}

export function acquireReferenceHeader() {
  const visited = new Set();
  const profile = extractProfileModule();
  function visit(request) {
    if (headerBoundaryFixtures[request]) return;
    const file = download(request);
    if (visited.has(file)) return;
    visited.add(file);
    const relative = path.relative(referenceRoot, file).replaceAll("\\", "/");
    const code = relative === PROFILE_REQUEST ? profile : readFileSync(file, "utf8");
    const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = ast.statements.filter(
      (node) =>
        (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) ||
        (ts.isExportDeclaration(node) && !node.isTypeOnly),
    );
    for (const node of imports) {
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
      const resolved = sourceRequest(node.moduleSpecifier.text, relative);
      if (resolved && !headerBoundaryFixtures[resolved] && sourceFile(resolved)) visit(resolved);
    }
    for (const match of code.matchAll(/@import\s*["']([^"']+)["']/g)) {
      const resolved = sourceRequest(match[1], relative);
      if (resolved && sourceFile(resolved)) visit(resolved);
    }
  }
  visit("components/betty/shell/dashboard-header.tsx");
  visit("components/betty/shell/dashboard-shell.module.css");
  return { sha: REFERENCE_SHA, files: [...visited], profileDeclarations: profile };
}

export const HEADER_STATE_LIMITATIONS = [
  "Snapshot data does not disable Export or Save in the frozen header. Pending plus empty data disables both through the original availability helper.",
  "The frozen notification bell has no disabled input. The fixture supplies the actual failed feed state; the source keeps its bell enabled for inspection and retry.",
];

/** Install before referencePlugin so the giant DashboardFrame module resolves to exact extracted exports. */
export function referenceHeaderPlugin() {
  return {
    name: "frozen-betty-header",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer) return;
      const normalized = importer.replaceAll("\\", "/");
      const relative =
        importer === PROFILE_ID
          ? PROFILE_REQUEST
          : normalized.startsWith(referenceRoot.replaceAll("\\", "/"))
            ? path.relative(referenceRoot, importer).replaceAll("\\", "/")
            : null;
      if (!relative) return;
      const resolved = sourceRequest(source, relative);
      if (resolved === "components/betty/shell/dashboard-shell" || resolved === PROFILE_REQUEST)
        return PROFILE_ID;
      if (headerBoundaryFixtures[resolved]) return BOUNDARY_PREFIX + resolved;
      if (importer === PROFILE_ID && resolved && sourceFile(resolved)) return download(resolved);
    },
    load(id) {
      if (id.startsWith(BOUNDARY_PREFIX))
        return headerBoundaryFixtures[id.slice(BOUNDARY_PREFIX.length)];
      if (id === PROFILE_ID)
        return ts.transpileModule(extractProfileModule(), {
          compilerOptions: {
            jsx: ts.JsxEmit.ReactJSX,
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
          },
        }).outputText;
    },
  };
}

if (process.argv.includes("--acquire")) {
  const result = acquireReferenceHeader();
  console.log(
    JSON.stringify({
      reference: result.sha,
      files: result.files.length,
      profile: result.profileDeclarations,
    }),
  );
}
