// Solution architecture for /betty/data-flow?view=architecture. The topology is a
// hand-written illustration (hosting isn't in the code), not a live status. The
// limits it quotes (pool size, cache TTL, rate limits, RAG settings, model
// budget) come from data-flow-graph.json, which is scanned from code.
// The scale-up components and the capacity maths are planning estimates.
// All visible copy lives in messages under betty.dataFlow.architecture.
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import type { FlowTranslate } from "./data-flow-layout";

/** The planning figures the page quotes. Model identifiers stay out: they are internal configuration. */
export type Facts = Omit<DataFlowGraph["architecture"], "models">;
export type Tier = 1 | 5 | 10 | 20;
export const TIERS: Tier[] = [1, 5, 10, 20];

export type Zone = "people" | "edge" | "app" | "data" | "ai" | "ops";
/** Zone titles are at `zones.<id>`. */
export const ZONES: Array<{ id: Zone }> = [
  { id: "people" },
  { id: "edge" },
  { id: "app" },
  { id: "data" },
  { id: "ai" },
  { id: "ops" },
];

/** Tiers at which a node can carry a `changes.at<tier>` note. */
export type ChangeTier = 5 | 10 | 20;

/** Copy for a node is at `nodes.<id>.{label,tech,description}`, plus `why` and `changes.<tier>`. */
export interface ArchNode {
  id: string;
  zone: Zone;
  /** First tier where this exists. 1 = running today. */
  from: Tier;
  /** Tier at which something else replaces it. */
  until?: Tier;
  /** Tiers at which it changes without being replaced. */
  changes?: ChangeTier[];
  /** Scale-up components carry a `why` message. */
  why?: boolean;
}

export const ARCH_NODES: ArchNode[] = [
  // People
  { id: "users", zone: "people", from: 1 },
  { id: "admins", zone: "people", from: 1 },

  // Front door
  { id: "dns", zone: "edge", from: 1 },
  { id: "waf", zone: "edge", from: 10, why: true },
  { id: "proxy", zone: "edge", from: 1, until: 5 },
  { id: "loadBalancer", zone: "edge", from: 5, why: true, changes: [20] },
  { id: "sso", zone: "edge", from: 10, why: true },

  // App
  { id: "app", zone: "app", from: 1, changes: [5, 10, 20] },
  { id: "auth", zone: "app", from: 1 },
  { id: "dashboard", zone: "app", from: 1 },
  { id: "askbetty", zone: "app", from: 1 },
  { id: "rag", zone: "app", from: 1 },
  { id: "intake", zone: "app", from: 1 },
  { id: "sync", zone: "app", from: 1, until: 10 },
  { id: "workers", zone: "app", from: 10, why: true },
  { id: "cache", zone: "app", from: 5, why: true },

  // Data
  { id: "database", zone: "data", from: 1, until: 10, changes: [5] },
  { id: "pooler", zone: "data", from: 5, why: true },
  { id: "managedDatabase", zone: "data", from: 10, why: true, changes: [20] },
  { id: "replica", zone: "data", from: 10, why: true, changes: [20] },
  { id: "fileStore", zone: "data", from: 1 },

  // AI
  { id: "modelService", zone: "ai", from: 1, changes: [10, 20] },
  { id: "embed", zone: "ai", from: 1 },
  { id: "gate", zone: "ai", from: 1 },
  { id: "budget", zone: "ai", from: 1 },

  // Ops
  { id: "knowledgeBase", zone: "ops", from: 1 },
  { id: "loaders", zone: "ops", from: 1 },
  { id: "deploy", zone: "ops", from: 1 },
  { id: "backups", zone: "ops", from: 1, until: 5 },
  { id: "pitr", zone: "ops", from: 5, why: true, changes: [20] },
  { id: "drcopy", zone: "ops", from: 1 },
  { id: "monitoring", zone: "ops", from: 5, why: true },
  { id: "dr", zone: "ops", from: 20, why: true },
];

/** Values every node description may use; the facts come from the scanned graph. */
export function nodeDescriptionValues(f: Facts, t: FlowTranslate) {
  const wholeHours = f.responseCacheTtlMinutes % 60 === 0;
  return {
    cacheLifetime: wholeHours
      ? t("cacheHours", { count: f.responseCacheTtlMinutes / 60 })
      : t("cacheMinutes", { count: f.responseCacheTtlMinutes }),
    dbReadSlots: f.dbReadSlots,
    dbPoolDefault: f.dbPoolDefault,
    turns: f.askBettyTurnsPerWindow,
    windowMinutes: f.askBettyWindowMinutes,
    chunkTarget: f.kbChunkTarget,
    chunkOverlap: f.kbChunkOverlap,
    rrfK: f.kbRrfK,
    topK: f.kbTopK,
    budget: f.monthlyModelBudgetSgd,
  };
}

export const ARCH_EDGES: Array<[string, string]> = [
  ["users", "dns"],
  ["admins", "dns"],
  ["dns", "waf"],
  ["waf", "loadBalancer"],
  ["dns", "proxy"],
  ["dns", "loadBalancer"],
  ["proxy", "app"],
  ["loadBalancer", "app"],
  ["sso", "auth"],
  ["users", "sso"],
  ["app", "auth"],
  ["app", "dashboard"],
  ["app", "askbetty"],
  ["app", "intake"],
  ["app", "sync"],
  ["app", "workers"],
  ["askbetty", "rag"],
  ["askbetty", "modelService"],
  ["askbetty", "gate"],
  ["askbetty", "dashboard"],
  ["rag", "embed"],
  ["intake", "modelService"],
  ["intake", "fileStore"],
  ["modelService", "budget"],
  ["dashboard", "cache"],
  ["askbetty", "cache"],
  ["dashboard", "database"],
  ["auth", "database"],
  ["rag", "database"],
  ["intake", "database"],
  ["sync", "database"],
  ["dashboard", "pooler"],
  ["auth", "pooler"],
  ["rag", "pooler"],
  ["intake", "pooler"],
  ["workers", "pooler"],
  ["pooler", "database"],
  ["pooler", "managedDatabase"],
  ["managedDatabase", "replica"],
  ["pooler", "replica"],
  ["dashboard", "managedDatabase"],
  ["rag", "managedDatabase"],
  ["sync", "knowledgeBase"],
  ["workers", "knowledgeBase"],
  ["workers", "embed"],
  ["sync", "embed"],
  ["loaders", "database"],
  ["loaders", "managedDatabase"],
  ["admins", "loaders"],
  ["database", "backups"],
  ["backups", "fileStore"],
  ["backups", "drcopy"],
  ["database", "pitr"],
  ["managedDatabase", "pitr"],
  ["pitr", "fileStore"],
  ["pitr", "drcopy"],
  ["pitr", "dr"],
  ["deploy", "app"],
  ["monitoring", "app"],
  ["monitoring", "managedDatabase"],
  ["monitoring", "database"],
];

export type NodeStatus = "today" | "changed" | "new" | "added";

export function nodesForTier(tier: Tier) {
  return ARCH_NODES.filter((n) => n.from <= tier && (n.until === undefined || tier < n.until)).map(
    (n) => {
      const changedAt = (n.changes ?? []).filter((t) => t <= tier);
      const status: NodeStatus =
        n.from === tier && tier !== 1
          ? "new"
          : n.from > 1
            ? "added"
            : changedAt.length
              ? "changed"
              : "today";
      // The most recent tier whose `changes.<tier>` note applies here.
      const changeTier = changedAt.at(-1);
      return { node: n, status, changeTier };
    },
  );
}

export function edgesForTier(tier: Tier) {
  const visible = new Set(nodesForTier(tier).map((n) => n.node.id));
  // Once the pooler exists, app parts reach the database through it.
  const viaPooler = visible.has("pooler");
  return ARCH_EDGES.filter(([a, b]) => {
    if (!visible.has(a) || !visible.has(b)) return false;
    if (
      viaPooler &&
      (b === "database" || b === "managedDatabase") &&
      a !== "pooler" &&
      a !== "loaders"
    )
      return false;
    if (visible.has("loadBalancer") && a === "dns" && b === "proxy") return false;
    if (visible.has("waf") && a === "dns" && b === "loadBalancer") return false;
    return true;
  });
}

// Capacity estimate

export interface Assumptions {
  baseUsers: number;
  peakShare: number;
  pageViewsPerActiveHour: number;
  cacheHitRate: number;
  readsPerUncachedView: number;
  avgReadMs: number;
  askTurnsPerUserDay: number;
  workDaysPerMonth: number;
  costPerTurnSgd: number;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  baseUsers: 50,
  peakShare: 0.25,
  pageViewsPerActiveHour: 15,
  cacheHitRate: 0.6,
  // lib/betty/db.ts: one dashboard page load fans out to about 70 reads.
  readsPerUncachedView: 70,
  // Dashboard queries are analytical; many take 50–300 ms, a few hit 3–8 s timeouts.
  avgReadMs: 120,
  askTurnsPerUserDay: 4,
  workDaysPerMonth: 22,
  costPerTurnSgd: 0.25,
};

// Planned shape per tier (what the diagram draws).
const PLANNED_CONTAINERS: Record<Tier, number> = { 1: 1, 5: 2, 10: 4, 20: 8 };
// Rough sustained read rate before the database becomes the bottleneck.
const DB_READ_CAPACITY: Record<Tier, number> = { 1: 400, 5: 900, 10: 2400, 20: 5000 };

export type Load = "ok" | "tight" | "over";

export interface CapacityRow {
  id: string;
  label: string;
  value: string;
  detail: string;
  load: Load;
}

const loadFor = (ratio: number): Load => (ratio < 0.7 ? "ok" : ratio <= 1 ? "tight" : "over");
const round = (n: number) => Math.round(n);

export function capacityFor(
  tier: Tier,
  a: Assumptions,
  f: Facts,
  t: FlowTranslate,
  /** What the database is at a tier (`capacity.page.database.<tier>`), read by the component. */
  database: (planned: Tier) => string,
  planned: Tier = tier,
): CapacityRow[] {
  const users = a.baseUsers * tier;
  const peakActive = users * a.peakShare;
  const viewsPerSec = (peakActive * a.pageViewsPerActiveHour) / 3600;
  const readsPerSec = viewsPerSec * (1 - a.cacheHitRate) * a.readsPerUncachedView;
  const containers = PLANNED_CONTAINERS[planned];
  const readSeconds = a.avgReadMs / 1000;
  const appCapacity = (containers * f.dbReadSlots) / readSeconds;
  const capacity = Math.min(appCapacity, DB_READ_CAPACITY[planned]);
  // A page's reads queue behind the read slots; time grows as 1 / (1 - utilisation).
  const utilisation = readsPerSec / capacity;
  const quietPageSeconds = (a.readsPerUncachedView / f.dbReadSlots) * readSeconds;
  const pageSeconds = utilisation >= 1 ? Infinity : quietPageSeconds / (1 - utilisation);
  const turnsMonth = users * a.askTurnsPerUserDay * a.workDaysPerMonth;
  const costMonth = turnsMonth * a.costPerTurnSgd;
  const connections = containers * f.dbPoolDefault;
  const resilient = planned >= 10;

  const uptime = resilient ? "resilient" : planned >= 5 ? "partial" : "down";
  const backup = planned >= 5 ? "continuous" : "daily";

  return [
    {
      id: "users",
      label: t("capacity.users.label"),
      value: t("capacity.users.value", { users: round(users) }),
      detail: t("capacity.users.detail", { active: round(peakActive) }),
      load: "ok",
    },
    {
      id: "page",
      label: t("capacity.page.label"),
      value: Number.isFinite(pageSeconds)
        ? t("capacity.page.value", { seconds: pageSeconds.toFixed(1) })
        : t("capacity.page.timeout"),
      detail: t("capacity.page.detail", {
        reads: round(readsPerSec),
        capacity: round(capacity),
        containers,
        slots: f.dbReadSlots,
        database: database(planned),
      }),
      load: pageSeconds < 3 ? "ok" : pageSeconds < 6 ? "tight" : "over",
    },
    {
      id: "db",
      label: t("capacity.db.label"),
      value: `${connections}`,
      detail:
        planned >= 5 ? t("capacity.db.pooled") : t("capacity.db.direct", { pool: f.dbPoolDefault }),
      load: planned >= 5 || connections <= 40 ? "ok" : "tight",
    },
    {
      id: "ai",
      label: t("capacity.ai.label"),
      value: t("capacity.ai.value", { cost: round(costMonth), budget: f.monthlyModelBudgetSgd }),
      detail: t("capacity.ai.detail", {
        turns: round(turnsMonth),
        costPerTurn: a.costPerTurnSgd.toFixed(2),
      }),
      load: loadFor(costMonth / f.monthlyModelBudgetSgd),
    },
    {
      id: "uptime",
      label: t("capacity.uptime.label"),
      value: t(`capacity.uptime.${uptime}.value`),
      detail: t(`capacity.uptime.${uptime}.detail`),
      load: resilient ? "ok" : tier >= 10 ? "over" : "tight",
    },
    {
      id: "backup",
      label: t("capacity.backup.label"),
      value: t(`capacity.backup.${backup}.value`),
      detail: t(`capacity.backup.${backup}.detail`),
      load: planned >= 5 ? "ok" : tier >= 5 ? "over" : "tight",
    },
  ];
}
