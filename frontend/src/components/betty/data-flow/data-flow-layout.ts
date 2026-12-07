// Turns the generated graph (lib/betty/data-flow-graph.json) into positioned
// nodes and edges. Columns read left to right in the direction data moves:
// ingestion -> tables -> API loaders -> modules (each a box of its components).
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";

import type { FlowGraph } from "./data-flow-props";

export type { DataFlowGraph, FlowGraph };
export type FlowModule = DataFlowGraph["modules"][number];
export type FlowLoader = DataFlowGraph["loaders"][number];
export type FlowTable = DataFlowGraph["tables"][number];
export type FlowWriter = DataFlowGraph["writers"][number];

export type FlowEntity =
  | { kind: "writer"; writer: FlowWriter }
  | { kind: "table"; table: FlowTable }
  | { kind: "loader"; loader: FlowLoader }
  | { kind: "module"; module: FlowModule }
  | { kind: "component"; module: FlowModule; file: string; lines: number };

export interface LaidOutNode {
  id: string;
  entity: FlowEntity;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string;
}

export interface LaidOutEdge {
  id: string;
  source: string;
  target: string;
}

export const WRITER_CATEGORY_LABEL: Record<FlowWriter["category"], string> = {
  "batch-loader": "batchLoader",
  "intake-agent": "intakeAgent",
  "sync-job": "syncJob",
  migration: "migrationSeed",
  "app-write": "appWrite",
};

const NODE_W = 232;
const NODE_H = 44;
const ROW_GAP = 10;
const COL_GAP = 160;
const COMPONENT_W = 208;
const COMPONENT_H = 36;
const MODULE_PAD = 14;
const MODULE_HEADER_H = 64;
const MODULE_GAP = 28;
const MODULE_COLS = 2;

export const COLUMN_TITLES = ["ingestion", "database", "loaders", "modules"] as const;

export const nodeId = {
  writer: (file: string) => `w:${file}`,
  table: (name: string) => `t:${name}`,
  loader: (key: string) => `l:${key}`,
  module: (id: string) => `m:${id}`,
  component: (moduleId: string, file: string) => `c:${moduleId}:${file}`,
};

export function technicalLabelKey(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, "_");
}

export type FlowTranslate = (key: string, values?: Record<string, string | number>) => string;

/** Node label by `technicalLabelKey(node id)`: file and table names, only ever sent with the technical graph. */
export type TechnicalLabels = Record<string, string>;

export function layoutDataFlow(graph: FlowGraph, t: FlowTranslate, labels: TechnicalLabels) {
  const edges: LaidOutEdge[] = [];
  const addEdge = (source: string, target: string) =>
    edges.push({ id: `${source}->${target}`, source, target });

  for (const writer of graph.writers)
    for (const table of writer.tables) addEdge(nodeId.writer(writer.file), nodeId.table(table));
  for (const table of graph.tables) {
    for (const base of table.derivedFrom) addEdge(nodeId.table(base), nodeId.table(table.name));
    for (const loader of table.readBy) addEdge(nodeId.table(table.name), nodeId.loader(loader));
  }
  for (const loader of graph.loaders)
    for (const used of loader.uses) addEdge(nodeId.loader(used), nodeId.loader(loader.key));
  for (const mod of graph.modules)
    for (const key of mod.dataKeys) addEdge(nodeId.loader(key), nodeId.module(mod.id));

  // Order each column by the average position of what it feeds, so lines run
  // mostly straight (one barycentre pass, right to left).
  const moduleRank = new Map(graph.modules.map((m, i) => [m.id, i]));
  const loaderRank = rankBy(
    graph.loaders.map((l) => l.key),
    (key) => {
      const consumers = graph.modules
        .filter((m) => m.dataKeys.includes(key))
        .map((m) => moduleRank.get(m.id)!);
      const users = graph.loaders
        .filter((l) => l.uses.includes(key))
        .flatMap((l) =>
          graph.modules.filter((m) => m.dataKeys.includes(l.key)).map((m) => moduleRank.get(m.id)!),
        );
      return mean(consumers.length ? consumers : users);
    },
  );
  const tableRank = rankBy(
    graph.tables.map((t) => t.name),
    (name) => {
      const table = graph.tables.find((t) => t.name === name)!;
      const direct = table.readBy.map((k) => loaderRank.get(k) ?? 0);
      if (direct.length) return mean(direct);
      const views = graph.tables.filter((t) => t.derivedFrom.includes(name));
      return mean(views.flatMap((v) => v.readBy.map((k) => loaderRank.get(k) ?? 0))) + 0.5;
    },
  );
  const writerRank = rankBy(
    graph.writers.map((w) => w.file),
    (file) => {
      const writer = graph.writers.find((w) => w.file === file)!;
      return mean(writer.tables.map((t) => tableRank.get(t) ?? 0));
    },
  );

  // Module boxes set the canvas height; the other columns spread evenly over it.
  const nodes: LaidOutNode[] = [];
  const moduleX = 3 * (NODE_W + COL_GAP);
  let y = 0;
  for (const mod of graph.modules) {
    const rows = Math.ceil(mod.components.length / MODULE_COLS);
    const width = MODULE_PAD * 2 + MODULE_COLS * COMPONENT_W + (MODULE_COLS - 1) * ROW_GAP;
    const height = MODULE_HEADER_H + rows * (COMPONENT_H + ROW_GAP) + MODULE_PAD;
    nodes.push({
      id: nodeId.module(mod.id),
      entity: { kind: "module", module: mod },
      label: t(`graph.${mod.id}.title`),
      sublabel: t(mod.move ? "technical.moduleSummary" : "technical.components", {
        count: mod.components.length,
        move: mod.move ? t(`graph.${mod.id}.move`) : "",
      }),
      x: moduleX,
      y,
      width,
      height,
    });
    mod.components.forEach((component, index) => {
      nodes.push({
        id: nodeId.component(mod.id, component.file),
        entity: { kind: "component", module: mod, file: component.file, lines: component.lines },
        label: labels[technicalLabelKey(nodeId.component(mod.id, component.file))] ?? "",
        sublabel: t(index === 0 ? "technical.entryLines" : "technical.lines", {
          count: component.lines,
        }),
        x: MODULE_PAD + (index % MODULE_COLS) * (COMPONENT_W + ROW_GAP),
        y: MODULE_HEADER_H + Math.floor(index / MODULE_COLS) * (COMPONENT_H + ROW_GAP),
        width: COMPONENT_W,
        height: COMPONENT_H,
        parentId: nodeId.module(mod.id),
      });
    });
    y += height + MODULE_GAP;
  }
  const canvasHeight = Math.max(y - MODULE_GAP, 0);

  // Loaders sit level with the modules they feed.
  const moduleCentre = new Map(
    nodes.filter((n) => n.entity.kind === "module").map((n) => [n.id, n.y + n.height / 2]),
  );
  const loaderTargets = graph.loaders
    .map((l) => {
      const centres = graph.modules
        .filter((m) => m.dataKeys.includes(l.key))
        .map((m) => moduleCentre.get(nodeId.module(m.id))!);
      return { loader: l, target: centres.length ? mean(centres) : canvasHeight / 2 };
    })
    .sort(
      (a, b) =>
        a.target - b.target || loaderRank.get(a.loader.key)! - loaderRank.get(b.loader.key)!,
    );
  const loaderYs = spreadToTargets(
    loaderTargets.map((l) => l.target),
    NODE_H + ROW_GAP * 4,
    canvasHeight,
  );
  loaderTargets.forEach(({ loader }, i) => {
    nodes.push({
      id: nodeId.loader(loader.key),
      entity: { kind: "loader", loader },
      label: labels[technicalLabelKey(nodeId.loader(loader.key))] ?? "",
      sublabel: t("technical.loaderSummary", {
        endpoint: loader.endpoint.replace(/^\/api\/dashboard\//, ""),
        count: loader.tables.length,
      }),
      x: 2 * (NODE_W + COL_GAP),
      y: loaderYs[i]!,
      width: NODE_W,
      height: NODE_H,
    });
  });

  pushColumn(
    nodes,
    [...graph.tables].sort(byRank(tableRank, (t) => t.name)),
    1,
    canvasHeight,
    (table) => ({
      id: nodeId.table(table.name),
      entity: { kind: "table", table },
      label: labels[technicalLabelKey(nodeId.table(table.name))] ?? "",
      sublabel:
        table.kind === "view"
          ? t("technical.viewOf", { count: table.derivedFrom.length })
          : table.readBy.length
            ? t("technical.readByCount", { count: table.readBy.length })
            : t("technical.readByViews"),
    }),
  );
  pushColumn(
    nodes,
    [...graph.writers].sort(byRank(writerRank, (w) => w.file)),
    0,
    canvasHeight,
    (writer) => ({
      id: nodeId.writer(writer.file),
      entity: { kind: "writer", writer },
      label: labels[technicalLabelKey(nodeId.writer(writer.file))] ?? "",
      sublabel: t("technical.writerSummary", {
        category: t(`technical.${WRITER_CATEGORY_LABEL[writer.category]}`),
        count: writer.tables.length,
      }),
    }),
  );

  return { nodes, edges, canvasHeight, columnX: [0, 1, 2, 3].map((c) => c * (NODE_W + COL_GAP)) };
}

/** Every node upstream and downstream of `id` (a module box counts as its components too). */
export function lineageOf(
  id: string,
  edges: readonly LaidOutEdge[],
  nodes: readonly LaidOutNode[],
) {
  const parentOf = new Map(nodes.filter((n) => n.parentId).map((n) => [n.id, n.parentId!]));
  const start = parentOf.get(id) ?? id;
  const out = new Set<string>([id, start]);
  const walk = (from: string, forward: boolean) => {
    const queue = [from];
    while (queue.length) {
      const current = queue.shift()!;
      for (const edge of edges) {
        const next = forward
          ? edge.source === current
            ? edge.target
            : null
          : edge.target === current
            ? edge.source
            : null;
        if (next && !out.has(next)) {
          out.add(next);
          queue.push(next);
        }
      }
    }
  };
  walk(start, false);
  walk(start, true);
  // A highlighted module lights all of its components.
  for (const node of nodes)
    if (node.parentId && out.has(node.parentId) && !parentOf.has(id)) out.add(node.id);
  return out;
}

export function baseName(file: string) {
  return file
    .split("/")
    .pop()!
    .replace(/\.(tsx?|mjs|js|py|sql)$/, "");
}

function pushColumn<T>(
  nodes: LaidOutNode[],
  items: T[],
  column: number,
  canvasHeight: number,
  build: (item: T) => Pick<LaidOutNode, "id" | "entity" | "label" | "sublabel">,
) {
  const step = NODE_H + ROW_GAP;
  const columnHeight = items.length * step - ROW_GAP;
  const offset = Math.max(0, (canvasHeight - columnHeight) / 2);
  const spacing =
    items.length > 1 ? Math.max(step, (canvasHeight - 2 * offset) / items.length) : step;
  items.forEach((item, i) => {
    nodes.push({
      ...build(item),
      x: column * (NODE_W + COL_GAP),
      y: offset + i * spacing,
      width: NODE_W,
      height: NODE_H,
    });
  });
}

/** Places sorted targets as close to their ideal y as possible without overlap. */
function spreadToTargets(targets: number[], minGap: number, maxY: number) {
  const ys: number[] = [];
  for (const target of targets) {
    const prev = ys.length ? ys[ys.length - 1]! + minGap : 0;
    ys.push(Math.max(prev, target - NODE_H / 2));
  }
  const overflow = ys.length ? ys[ys.length - 1]! + NODE_H - maxY : 0;
  if (overflow > 0)
    for (let i = ys.length - 1, limit = maxY - NODE_H; i >= 0; i--, limit -= minGap)
      ys[i] = Math.max(0, Math.min(ys[i]!, limit));
  return ys;
}

function rankBy(keys: string[], score: (key: string) => number) {
  return new Map(keys.map((key) => [key, score(key)]));
}

function byRank<T>(rank: Map<string, number>, key: (item: T) => string) {
  return (a: T, b: T) =>
    (rank.get(key(a)) ?? 0) - (rank.get(key(b)) ?? 0) || key(a).localeCompare(key(b));
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
}
