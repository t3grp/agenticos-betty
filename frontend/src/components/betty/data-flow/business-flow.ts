// Business view: source file -> what Betty learns -> the page that shows it.
// Every edge is derived from data-flow-graph.json; business-catalog.ts only
// supplies the plain-English names.
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import {
  SOURCE_FILES,
  TOPICS,
  TOPIC_BY_TABLE,
  type SourceFile,
  type Topic,
  type TopicId,
} from "./business-catalog";

export interface BusinessSource {
  source: SourceFile;
  writers: string[];
  tables: string[];
  topics: TopicId[];
}

export interface BusinessTopic {
  topic: Topic;
  tables: string[];
  modules: string[];
}

export interface BusinessFlow {
  sources: BusinessSource[];
  topics: BusinessTopic[];
  modules: DataFlowGraph["modules"];
  /** Graph writers no source claims; the guard test requires this to be empty. */
  unclaimedWriters: string[];
  /** Graph tables with no plain-English topic; the guard test requires this to be empty. */
  unnamedTables: string[];
}

export function buildBusinessFlow(graph: DataFlowGraph): BusinessFlow {
  const tableByName = new Map(graph.tables.map((t) => [t.name, t]));

  const claimed = new Set<string>();
  const claim = (source: SourceFile) =>
    graph.writers.filter((w) => source.writers.some((re) => re.test(w.file))).map((w) => w.file);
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
    const tables = Object.keys(topic.tables).filter((t) => tableByName.has(t));
    const modules = new Set<string>();
    if (topic.behindTheScenes) return { topic, tables, modules: [] };
    for (const table of tables)
      for (const loader of loadersForTable(table))
        for (const m of modulesForLoader(loader)) modules.add(m);
    return {
      topic,
      tables,
      modules: [...modules].sort((a, b) => moduleOrder.get(a)! - moduleOrder.get(b)!),
    };
  }).filter((t) => t.tables.length > 0);

  return {
    sources,
    topics,
    modules: graph.modules,
    unclaimedWriters: graph.writers.map((w) => w.file).filter((f) => !claimed.has(f)),
    unnamedTables: graph.tables.map((t) => t.name).filter((t) => !TOPIC_BY_TABLE.has(t)),
  };
}

export function plainModuleName(title: string) {
  return title.replace(/^M\d+\s+/, "");
}
