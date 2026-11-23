// Business view: source file -> what Betty learns -> the page that shows it. The types and the
// browser side of it. The edges are derived from data-flow-graph.json on the server
// (lib/betty/server/data-flow.ts); business-catalog.ts only supplies the plain-English names.
import {
  SOURCE_FILES,
  TOPICS,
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
  /** One plain sentence per table, English only; empty unless the technical view is on. */
  notes: Record<string, string>;
  modules: string[];
}

/** What the business view needs of a module: no component paths, no data-loader keys. */
export interface BusinessModule {
  id: string;
  title: string;
  route: string;
  move: string | null;
  question: string | null;
  /** False for a page made of prepared content, which no loader feeds. */
  hasData: boolean;
}

export interface BusinessFlow {
  /** Whether the writer scripts and table names are present; false for the public view. */
  technical: boolean;
  sources: BusinessSource[];
  topics: BusinessTopic[];
  modules: BusinessModule[];
}

export function plainModuleName(title: string) {
  return title.replace(/^M\d+\s+/, "");
}

/**
 * The flow as the server sends it to the browser: plain data, so no catalog entry (those hold
 * regular expressions) and, unless `technical`, no writer script path and no table name.
 */
export interface PublicBusinessFlow {
  technical: boolean;
  sources: Array<{ id: string; writers: string[]; tables: string[]; topics: TopicId[] }>;
  topics: Array<{
    id: TopicId;
    tables: string[];
    notes: Record<string, string>;
    modules: string[];
  }>;
  modules: BusinessModule[];
}

export function hydrateFlow(flow: PublicBusinessFlow): BusinessFlow {
  return {
    technical: flow.technical,
    sources: flow.sources.map((s) => ({ ...s, source: SOURCE_FILES.find((f) => f.id === s.id)! })),
    topics: flow.topics.map((t) => ({ ...t, topic: TOPICS.find((x) => x.id === t.id)! })),
    modules: flow.modules,
  };
}
