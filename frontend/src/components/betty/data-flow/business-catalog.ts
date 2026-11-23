// Plain-English names for the business view of /data-flow, safe for the browser. The edges are
// not written here: they come from lib/betty/data-flow-graph.json (which scripts write which
// tables, which tables reach which module), and the script and table names that match them live
// in lib/betty/server/data-flow-catalog.ts, which the browser never imports. The guard test fails
// when the graph gains a table or a writer script that the server catalog doesn't name yet.

export type ArrivalRoute = "batch" | "upload" | "knowledge-base" | "built-in";

export const ARRIVAL_LABEL: Record<ArrivalRoute, string> = {
  batch: "batch",
  upload: "upload",
  "knowledge-base": "knowledgeBase",
  "built-in": "built-in",
};

export type SourceOrigin = "internal" | "external" | "betty";

export interface SourceFile {
  id: string;
  /** Whose data this is: the client's own, an outside market source, or Betty's own built-in content. */
  origin: SourceOrigin;
  nameKey: string;
  descriptionKey: string;
  formatKey: string;
  arrives: ArrivalRoute;
  /** When a script loads several files at once, the topics this file covers. */
  topics?: TopicId[];
  /** Only claims writer scripts no other source claims. */
  fallback?: boolean;
}

export type TopicId =
  | "workforce"
  | "contractors"
  | "skills"
  | "learning"
  | "attrition"
  | "hiring"
  | "talent-plan"
  | "client-demand"
  | "labour-market"
  | "employer-reputation"
  | "job-market"
  | "role-families"
  | "strategy"
  | "reference"
  | "file-history";

export interface Topic {
  id: TopicId;
  nameKey: string;
  descriptionKey: string;
  /** Supports every page (traceability) rather than feeding one chart. */
  behindTheScenes?: boolean;
}

export const TOPICS: Topic[] = [
  {
    id: "workforce",
    nameKey: "workforce.name",
    descriptionKey: "workforce.description",
  },
  {
    id: "contractors",
    nameKey: "contractors.name",
    descriptionKey: "contractors.description",
  },
  {
    id: "skills",
    nameKey: "skills.name",
    descriptionKey: "skills.description",
  },
  {
    id: "learning",
    nameKey: "learning.name",
    descriptionKey: "learning.description",
  },
  {
    id: "attrition",
    nameKey: "attrition.name",
    descriptionKey: "attrition.description",
  },
  {
    id: "hiring",
    nameKey: "hiring.name",
    descriptionKey: "hiring.description",
  },
  {
    id: "talent-plan",
    nameKey: "talent-plan.name",
    descriptionKey: "talent-plan.description",
  },
  {
    id: "client-demand",
    nameKey: "client-demand.name",
    descriptionKey: "client-demand.description",
  },
  {
    id: "labour-market",
    nameKey: "labour-market.name",
    descriptionKey: "labour-market.description",
  },
  {
    id: "employer-reputation",
    nameKey: "employer-reputation.name",
    descriptionKey: "employer-reputation.description",
  },
  {
    id: "job-market",
    nameKey: "job-market.name",
    descriptionKey: "job-market.description",
  },
  {
    id: "role-families",
    nameKey: "role-families.name",
    descriptionKey: "role-families.description",
  },
  {
    id: "strategy",
    nameKey: "strategy.name",
    descriptionKey: "strategy.description",
  },
  {
    id: "reference",
    nameKey: "reference.name",
    descriptionKey: "reference.description",
  },
  {
    id: "file-history",
    nameKey: "file-history.name",
    behindTheScenes: true,
    descriptionKey: "file-history.description",
  },
];

export const SOURCE_FILES: SourceFile[] = [
  {
    id: "headcount",
    origin: "internal",
    nameKey: "headcount.name",
    descriptionKey: "headcount.description",
    formatKey: "headcount.format",
    arrives: "batch",
    topics: ["workforce", "file-history"],
  },
  {
    id: "contractors",
    origin: "internal",
    nameKey: "contractors.name",
    descriptionKey: "contractors.description",
    formatKey: "contractors.format",
    arrives: "batch",
    topics: ["contractors"],
  },
  {
    id: "skills",
    origin: "internal",
    nameKey: "skills.name",
    descriptionKey: "skills.description",
    formatKey: "skills.format",
    arrives: "batch",
    topics: ["skills"],
  },
  {
    id: "learning",
    origin: "internal",
    nameKey: "learning.name",
    descriptionKey: "learning.description",
    formatKey: "learning.format",
    arrives: "batch",
    topics: ["learning"],
  },
  {
    id: "attrition",
    origin: "internal",
    nameKey: "attrition.name",
    descriptionKey: "attrition.description",
    formatKey: "attrition.format",
    arrives: "batch",
    topics: ["attrition", "file-history"],
  },
  {
    id: "recruiting",
    origin: "internal",
    nameKey: "recruiting.name",
    descriptionKey: "recruiting.description",
    formatKey: "recruiting.format",
    arrives: "batch",
    topics: ["hiring", "file-history"],
  },
  {
    id: "atp",
    origin: "internal",
    nameKey: "atp.name",
    descriptionKey: "atp.description",
    formatKey: "atp.format",
    arrives: "batch",
    topics: ["talent-plan", "file-history"],
  },
  {
    id: "ddss",
    origin: "internal",
    nameKey: "ddss.name",
    descriptionKey: "ddss.description",
    formatKey: "ddss.format",
    arrives: "batch",
    topics: ["client-demand", "file-history"],
  },
  {
    id: "linkedin",
    origin: "external",
    nameKey: "linkedin.name",
    descriptionKey: "linkedin.description",
    formatKey: "linkedin.format",
    arrives: "batch",
    topics: ["labour-market"],
  },
  {
    id: "michael-page",
    origin: "external",
    nameKey: "michael-page.name",
    descriptionKey: "michael-page.description",
    formatKey: "michael-page.format",
    arrives: "batch",
    topics: ["employer-reputation"],
  },
  {
    id: "glassdoor",
    origin: "external",
    nameKey: "glassdoor.name",
    descriptionKey: "glassdoor.description",
    formatKey: "glassdoor.format",
    arrives: "batch",
    topics: ["employer-reputation"],
  },
  {
    id: "strategy",
    origin: "internal",
    nameKey: "strategy.name",
    descriptionKey: "strategy.description",
    formatKey: "strategy.format",
    arrives: "batch",
  },
  {
    id: "settings-upload",
    origin: "internal",
    nameKey: "settings-upload.name",
    descriptionKey: "settings-upload.description",
    formatKey: "settings-upload.format",
    arrives: "upload",
  },
  {
    id: "ask-betty-upload",
    origin: "internal",
    nameKey: "ask-betty-upload.name",
    descriptionKey: "ask-betty-upload.description",
    formatKey: "ask-betty-upload.format",
    arrives: "upload",
  },
  {
    id: "ask-betty-saved-table",
    origin: "internal",
    nameKey: "ask-betty-saved-table.name",
    descriptionKey: "ask-betty-saved-table.description",
    formatKey: "ask-betty-saved-table.format",
    arrives: "upload",
  },
  {
    id: "reference",
    origin: "betty",
    nameKey: "reference.name",
    descriptionKey: "reference.description",
    formatKey: "reference.format",
    arrives: "built-in",
  },
  {
    id: "job-ads",
    origin: "external",
    nameKey: "job-ads.name",
    descriptionKey: "job-ads.description",
    formatKey: "job-ads.format",
    arrives: "built-in",
  },
  {
    id: "job-families",
    origin: "betty",
    nameKey: "job-families.name",
    descriptionKey: "job-families.description",
    formatKey: "job-families.format",
    arrives: "built-in",
  },
  {
    id: "set-up",
    origin: "betty",
    nameKey: "set-up.name",
    descriptionKey: "set-up.description",
    formatKey: "set-up.format",
    arrives: "built-in",
    fallback: true,
  },
];
