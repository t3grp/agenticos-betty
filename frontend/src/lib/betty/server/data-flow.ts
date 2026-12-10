/**
 * Server only: reads the scanned graph and decides what the browser may see.
 *
 * The graph names real source files, database tables, API loaders and endpoints, and the technical
 * labels and table notes describe them. They are sent only when `BETTY_DATA_FLOW_TECHNICAL` is
 * exactly `true`. None of this, nor the catalog that matches script names, may be imported by a
 * client component: data-flow-bundle.test.ts fails if one is.
 */
import graph from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import type { DataFlowProps, FlowGraph } from "@/components/betty/data-flow/data-flow-props";
import {
  SOURCE_FILES,
  TOPICS,
  type SourceFile,
  type TopicId,
} from "@/components/betty/data-flow/business-catalog";
import type {
  BusinessFlow,
  BusinessSource,
  BusinessTopic,
  PublicBusinessFlow,
} from "@/components/betty/data-flow/business-flow";
import { SOURCE_WRITERS, TOPIC_BY_TABLE, TOPIC_TABLES } from "./data-flow-catalog";
import technicalCopy from "./data-flow-technical.json";

export const DATA_FLOW_TECHNICAL_ENV = "BETTY_DATA_FLOW_TECHNICAL";

/** The flow before it is trimmed for the browser, with the lists the guard test checks. */
export interface BuiltBusinessFlow extends BusinessFlow {
  /** Graph writers no source claims; the guard test requires this to be empty. */
  unclaimedWriters: string[];
  /** Graph tables with no plain-English topic; the guard test requires this to be empty. */
  unnamedTables: string[];
}

export function buildBusinessFlow(graph: DataFlowGraph): BuiltBusinessFlow {
  const tableByName = new Map(graph.tables.map((t) => [t.name, t]));

  const claimed = new Set<string>();
  const claim = (source: SourceFile) =>
    graph.writers
      .filter((w) => (SOURCE_WRITERS[source.id] ?? []).some((re) => re.test(w.file)))
      .map((w) => w.file);
  const specific = SOURCE_FILES.filter((s) => !s.fallback).map((source) => {
    const writers = claim(source);
    writers.forEach((w) => claimed.add(w));
    return { source, writers };
  });
  const fallback = SOURCE_FILES.filter((s) => s.fallback).map((source) => ({
    source,
    writers: claim(source).filter((w) => !claimed.has(w)),
  }));
  fallback.forEach(({ writers }) => writers.forEach((w) => claimed.add(w)));

  const sources: BusinessSource[] = [...specific, ...fallback]
    .map(({ source, writers }) => {
      const written = new Set(
        graph.writers.filter((w) => writers.includes(w.file)).flatMap((w) => w.tables),
      );
      const tables = [...written]
        .filter((t) => !source.topics || source.topics.includes(TOPIC_BY_TABLE.get(t)!))
        .sort();
      const topics = [
        ...new Set(
          tables.map((t) => TOPIC_BY_TABLE.get(t)).filter((t): t is TopicId => Boolean(t)),
        ),
      ];
      return { source, writers, tables, topics };
    })
    .filter((s) => s.writers.length > 0);

  // Which loaders can see a table: its own readers, plus readers of any view built on it.
  const loadersForTable = (name: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(name)) return new Set();
    seen.add(name);
    const out = new Set(tableByName.get(name)?.readBy ?? []);
    for (const view of graph.tables.filter((t) => t.derivedFrom.includes(name))) {
      for (const loader of loadersForTable(view.name, seen)) out.add(loader);
    }
    return out;
  };
  // Only the loaders a page asks for itself. Loaders also call each other
  // (e.g. the action loader reuses skills), which the technical view shows;
  // following those here would link nearly every topic to every page.
  const modulesForLoader = (key: string) =>
    graph.modules.filter((m) => m.dataKeys.includes(key)).map((m) => m.id);

  const moduleOrder = new Map(graph.modules.map((m, i) => [m.id, i]));
  const topics: BusinessTopic[] = TOPICS.map((topic) => {
    const tables = TOPIC_TABLES[topic.id].filter((t) => tableByName.has(t));
    const modules = new Set<string>();
    if (topic.behindTheScenes) return { topic, tables, notes: {}, modules: [] };
    for (const table of tables)
      for (const loader of loadersForTable(table))
        for (const m of modulesForLoader(loader)) modules.add(m);
    return {
      topic,
      tables,
      notes: {},
      modules: [...modules].sort((a, b) => moduleOrder.get(a)! - moduleOrder.get(b)!),
    };
  }).filter((t) => t.tables.length > 0);

  return {
    technical: true,
    sources,
    topics,
    modules: graph.modules.map((m) => ({
      id: m.id,
      title: m.title,
      route: m.route,
      move: m.move,
      question: m.question,
      hasData: m.dataKeys.length > 0,
    })),
    unclaimedWriters: graph.writers.map((w) => w.file).filter((f) => !claimed.has(f)),
    unnamedTables: graph.tables.map((t) => t.name).filter((t) => !TOPIC_BY_TABLE.has(t)),
  };
}

const TABLE_NOTES: Record<string, Record<string, string>> = technicalCopy.tableNotes;

/** Plain data for the browser: no catalog entry and, unless `technical`, no script path or table. */
export function toPublicFlow(flow: BusinessFlow, technical: boolean): PublicBusinessFlow {
  return {
    technical,
    sources: flow.sources.map((s) => ({
      id: s.source.id,
      writers: technical ? s.writers : [],
      tables: technical ? s.tables : [],
      topics: s.topics,
    })),
    topics: flow.topics.map((t) => ({
      id: t.topic.id as TopicId,
      tables: technical ? t.tables : [],
      notes: technical
        ? Object.fromEntries(t.tables.map((name) => [name, TABLE_NOTES[t.topic.id]?.[name] ?? ""]))
        : {},
      modules: t.modules,
    })),
    modules: flow.modules,
  };
}

/** The planning figures the browser may receive, named one by one: a field added to the scan is kept back until someone lists it here. */
function publicFacts(a: DataFlowGraph["architecture"]): DataFlowProps["facts"] {
  return {
    dbPoolDefault: a.dbPoolDefault,
    dbReadSlots: a.dbReadSlots,
    responseCacheTtlMinutes: a.responseCacheTtlMinutes,
    askBettyTurnsPerWindow: a.askBettyTurnsPerWindow,
    askBettyWindowMinutes: a.askBettyWindowMinutes,
    kbChunkTarget: a.kbChunkTarget,
    kbChunkOverlap: a.kbChunkOverlap,
    kbTopK: a.kbTopK,
    kbRrfK: a.kbRrfK,
    monthlyModelBudgetSgd: a.monthlyModelBudgetSgd,
  };
}

/** The scanned graph as the browser may receive it: every element keeps only the fields listed here. */
export function clientTechnicalGraph(full: DataFlowGraph): FlowGraph {
  return {
    modules: full.modules.map((m) => ({
      id: m.id,
      title: m.title,
      route: m.route,
      move: m.move,
      question: m.question,
      entry: m.entry,
      components: m.components.map((c) => ({ file: c.file, lines: c.lines })),
      staticData: m.staticData,
      dataKeys: m.dataKeys,
    })),
    loaders: full.loaders.map((l) => ({
      key: l.key,
      endpoint: l.endpoint,
      fn: l.fn,
      file: l.file,
      line: l.line,
      route: l.route,
      tables: l.tables,
      uses: l.uses,
      via: l.via,
    })),
    tables: full.tables.map((t) => ({
      name: t.name,
      kind: t.kind,
      derivedFrom: t.derivedFrom,
      readBy: t.readBy,
      writtenBy: t.writtenBy,
    })),
    writers: full.writers.map((w) => ({
      file: w.file,
      category: w.category,
      label: w.label,
      tables: w.tables,
    })),
    architecture: publicFacts(full.architecture),
  };
}

export function loadDataFlow(env: Record<string, string | undefined> = process.env): DataFlowProps {
  const full = graph as DataFlowGraph;
  const technical = env[DATA_FLOW_TECHNICAL_ENV] === "true";
  const facts = publicFacts(full.architecture);
  return {
    flow: toPublicFlow(buildBusinessFlow(full), technical),
    facts,
    // Explicit fields only: the model identifiers (architecture.models) are never listed here.
    technical: technical
      ? {
          graph: clientTechnicalGraph(full),
          labels: technicalCopy.labels,
        }
      : null,
  };
}
