import { ApiError, apiClient } from "@/lib/api-client";

/**
 * Betty Phase 3 — the remaining features (issue #387, plan #415):
 * deployment, pilot review, scheduled refresh, reconciliation rules,
 * scale-out, care hooks, agent tuning, production UAT, connectors,
 * quarterly 5B, security review and the learning loop.
 *
 * Data path (the #415 decision, taken backend-first): these panels read
 * the backend synthetic envelope from `/api/v1/betty/phase3/*` through the
 * `/api/betty/phase3/*` platform proxy. There is deliberately NO TypeScript
 * fixture fallback for these twelve — if the backend is default-off
 * (`BETTY_PHASE3_SYNTHETIC_ENABLED` unset), not wired yet, or refuses the
 * caller, the panel renders an unavailable state instead of invented
 * figures. The core views read the backend core aggregate on the same
 * envelope (./phase3.ts), falling back to a labelled fixture while the
 * API is default-off; these twelve deliberately have no such fallback.
 *
 * Every answer must carry the Phase3Envelope label (synthetic, draft,
 * persisted nothing, commits nothing). An answer without it is refused
 * here rather than rendered, so unlabelled data can never reach the page
 * wearing a synthetic banner.
 */

export type Phase3Envelope<T = unknown> = {
  synthetic: true;
  data_classification: string;
  state: "draft";
  persisted: false;
  commits_nothing: true;
  source_modules: string[];
  data: T;
};

export type Phase3ExtensionFeatureId =
  | "integrations"
  | "deployment"
  | "pilotSupport"
  | "scheduledRefresh"
  | "reconciliationTesting"
  | "scaleOut"
  | "careHooks"
  | "agentTuning"
  | "productionUat"
  | "connectorsSecurity"
  | "quarterly5b"
  | "securityReview"
  | "learningLoop";

export type Phase3ExtensionTab =
  | "integrations"
  | "deployment"
  | "pilotReview"
  | "refresh"
  | "rules"
  | "scaleOut"
  | "care"
  | "agentTuning"
  | "uat"
  | "connectors"
  | "quarterly5b"
  | "securityReview"
  | "learningLoop";

export type Phase3ExtensionFeature = {
  id: Phase3ExtensionFeatureId;
  /** `?tab=` value on the Phase 3 page; also the i18n tab key. */
  tab: Phase3ExtensionTab;
  /** apiClient path; the proxy forwards it to the backend v1 API plus this path. */
  endpoint: string;
  /** Backend module slug, as named in the envelope's source_modules. */
  moduleSlug: string;
};

/**
 * One entry per remaining feature, in #415 wave order (3b trust/ingest,
 * 3c operations, 3d scale/handover last). Endpoint names are the #415
 * plan's proposed routes; if the backend wave lands different names,
 * this table is the only frontend place that changes.
 */
export const PHASE3_EXTENSION_FEATURES: readonly Phase3ExtensionFeature[] = [
  {
    id: "integrations",
    tab: "integrations",
    endpoint: "/betty/phase3/integrations/synthetic",
    moduleSlug: "integrations",
  },
  {
    id: "connectorsSecurity",
    tab: "connectors",
    endpoint: "/betty/phase3/connectors-security/synthetic",
    moduleSlug: "connectors_security_pack",
  },
  {
    id: "securityReview",
    tab: "securityReview",
    endpoint: "/betty/phase3/security-review/synthetic",
    moduleSlug: "security_review",
  },
  {
    id: "deployment",
    tab: "deployment",
    endpoint: "/betty/phase3/deployment-aws/synthetic",
    moduleSlug: "deployment_aws",
  },
  {
    id: "reconciliationTesting",
    tab: "rules",
    endpoint: "/betty/phase3/reconciliation-testing/synthetic",
    moduleSlug: "reconciliation_testing_rules",
  },
  {
    id: "scheduledRefresh",
    tab: "refresh",
    endpoint: "/betty/phase3/scheduled-refresh/synthetic",
    moduleSlug: "scheduled_refresh_analytical",
  },
  {
    id: "pilotSupport",
    tab: "pilotReview",
    endpoint: "/betty/phase3/pilot-support/synthetic",
    moduleSlug: "pilot_support_rp_review",
  },
  {
    id: "quarterly5b",
    tab: "quarterly5b",
    endpoint: "/betty/phase3/quarterly-5b/synthetic",
    moduleSlug: "quarterly_5b_execution_views",
  },
  {
    id: "careHooks",
    tab: "care",
    endpoint: "/betty/phase3/care-hooks/synthetic",
    moduleSlug: "care_maintenance_hooks",
  },
  {
    id: "agentTuning",
    tab: "agentTuning",
    endpoint: "/betty/phase3/agent-tuning/synthetic",
    moduleSlug: "agent_tuning",
  },
  {
    id: "learningLoop",
    tab: "learningLoop",
    endpoint: "/betty/phase3/learning-loop/synthetic",
    moduleSlug: "learning_loop",
  },
  {
    id: "scaleOut",
    tab: "scaleOut",
    endpoint: "/betty/phase3/scale-out/synthetic",
    moduleSlug: "scale_out_plan",
  },
  {
    id: "productionUat",
    tab: "uat",
    endpoint: "/betty/phase3/production-uat/synthetic",
    moduleSlug: "production_uat_handover",
  },
] as const;

export const PHASE3_EXTENSION_TABS: readonly Phase3ExtensionTab[] = PHASE3_EXTENSION_FEATURES.map(
  (feature) => feature.tab,
);

export function phase3ExtensionByTab(tab: string): Phase3ExtensionFeature | null {
  return PHASE3_EXTENSION_FEATURES.find((feature) => feature.tab === tab) ?? null;
}

export function phase3ExtensionById(id: Phase3ExtensionFeatureId): Phase3ExtensionFeature {
  const feature = PHASE3_EXTENSION_FEATURES.find((entry) => entry.id === id);
  // i18n-exempt: developer error, never rendered
  if (!feature) throw new Error(`unknown Phase 3 extension feature: ${id}`);
  return feature;
}

export type Phase3StatusData = {
  enabled: boolean;
  enable_env: string;
  modules: Record<string, { available: boolean; draft_pr: number }>;
};

export type Phase3UnavailableReason = "disabled" | "notWired" | "forbidden" | "error";

export class Phase3UnavailableError extends Error {
  readonly reason: Phase3UnavailableReason;
  readonly status: number | null;

  constructor(reason: Phase3UnavailableReason, status: number | null) {
    // i18n-exempt: a diagnostic read by code; the panel renders catalog copy
    super(`Betty Phase 3 synthetic API unavailable: ${reason}`);
    this.name = "Phase3UnavailableError";
    this.reason = reason;
    this.status = status;
  }
}

/**
 * Refuse anything that is not the labelled synthetic envelope. The check
 * is structural and strict on the four safety fields; `data` itself stays
 * unknown-shaped and is normalised for display below.
 */
export function parsePhase3Envelope(payload: unknown): Phase3Envelope {
  if (typeof payload !== "object" || payload === null) {
    throw new Phase3UnavailableError("error", null);
  }
  const record = payload as Record<string, unknown>;
  if (
    record.synthetic !== true ||
    record.state !== "draft" ||
    record.persisted !== false ||
    record.commits_nothing !== true ||
    typeof record.data_classification !== "string"
  ) {
    throw new Phase3UnavailableError("error", null);
  }
  return {
    synthetic: true,
    data_classification: record.data_classification,
    state: "draft",
    persisted: false,
    commits_nothing: true,
    source_modules: Array.isArray(record.source_modules)
      ? record.source_modules.filter((slug): slug is string => typeof slug === "string")
      : [],
    data: record.data ?? null,
  };
}

function unavailableFrom(error: unknown): Phase3UnavailableError {
  if (error instanceof Phase3UnavailableError) return error;
  if (error instanceof ApiError) {
    // 503 is the backend's default-off / module-not-merged refusal; 404
    // means the route (or its frontend proxy mount) is not wired yet;
    // 401/403 mean the signed-in session lacks betty:view.
    if (error.status === 503) return new Phase3UnavailableError("disabled", error.status);
    if (error.status === 404) return new Phase3UnavailableError("notWired", error.status);
    if (error.status === 401 || error.status === 403) {
      return new Phase3UnavailableError("forbidden", error.status);
    }
    return new Phase3UnavailableError("error", error.status);
  }
  return new Phase3UnavailableError("error", null);
}

/**
 * Answered even while the synthetic API is disabled (still behind
 * betty:view), so the page can explain the refusal instead of erroring.
 */
export async function fetchBettyPhase3Status(): Promise<Phase3Envelope<Phase3StatusData>> {
  try {
    const payload = await apiClient.get<unknown>("/betty/phase3/status");
    const envelope = parsePhase3Envelope(payload);
    const data = envelope.data as Partial<Phase3StatusData> | null;
    return {
      ...envelope,
      data: {
        enabled: data?.enabled === true,
        enable_env: typeof data?.enable_env === "string" ? data.enable_env : "",
        modules: typeof data?.modules === "object" && data.modules !== null ? data.modules : {},
      },
    };
  } catch (error) {
    throw unavailableFrom(error);
  }
}

/**
 * One feature's synthetic summary. Read-only by construction: this module
 * exposes no POST/preview caller, so no panel built on it can persist,
 * promote, sign off or commit anything.
 */
export async function fetchBettyPhase3Extension(
  id: Phase3ExtensionFeatureId,
): Promise<Phase3Envelope> {
  const feature = phase3ExtensionById(id);
  try {
    const payload = await apiClient.get<unknown>(feature.endpoint);
    return parsePhase3Envelope(payload);
  } catch (error) {
    throw unavailableFrom(error);
  }
}

/* ------------------------------------------------------------------ */
/* Display normalisation                                               */
/*                                                                     */
/* The backend summaries are module-shaped (counts, checks, ledgers,   */
/* queues). Rather than twelve bespoke row types that break whenever   */
/* a module renames a field, the panel renders a bounded, generic      */
/* view: scalar summary entries, one table per array of flat objects,  */
/* one list per array of scalars, and provenance pulled out on its     */
/* own. The preferred contract (see NOTES) is data.summary /           */
/* data.checks / data.items / data.provenance; anything else shaped    */
/* like the modules' self-check dicts still renders instead of         */
/* blanking.                                                           */
/* ------------------------------------------------------------------ */

export type Phase3ExtensionEntry = { key: string; value: string };
export type Phase3ExtensionTable = {
  name: string;
  columns: string[];
  rows: string[][];
  truncated: boolean;
};
export type Phase3ExtensionList = { name: string; items: string[]; truncated: boolean };

export type Phase3ExtensionView = {
  summary: Phase3ExtensionEntry[];
  provenance: Phase3ExtensionEntry[];
  tables: Phase3ExtensionTable[];
  lists: Phase3ExtensionList[];
};

const MAX_ROWS = 50;
const MAX_COLUMNS = 8;
const MAX_ITEMS = 50;
const MAX_CELL_CHARS = 160;

/**
 * Defence in depth, mirroring the backend's forbidden-column refusal:
 * string values under secret/payroll-shaped keys never render, even if a
 * future module summary echoes one. Numeric/boolean counts under such
 * keys (e.g. `secrets_refused: 2`) are safe and stay visible.
 */
const SENSITIVE_KEY = /(password|secret|token|api[_-]?key|payroll|compensation|salary)/i;

const PROVENANCE_KEYS = new Set([
  "source",
  "source_system",
  "source_file",
  "extract_date",
  "load_id",
  "load_timestamp",
  "generated_at",
  "owner_role",
  "owner",
  "rule_set_version",
  "snapshot_hash",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScalar(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function cellText(key: string, value: unknown): string | null {
  if (typeof value === "string" && SENSITIVE_KEY.test(key)) return null;
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" || typeof value === "string") {
    const text = String(value);
    return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
  }
  const text = JSON.stringify(value) ?? "";
  return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
}

function scalarEntries(
  record: Record<string, unknown>,
  prefix: string,
  into: Phase3ExtensionEntry[],
): void {
  for (const [key, value] of Object.entries(record)) {
    if (!isScalar(value)) continue;
    const text = cellText(key, value);
    if (text !== null) into.push({ key: prefix ? `${prefix}.${key}` : key, value: text });
  }
}

function tableFrom(name: string, rows: Record<string, unknown>[]): Phase3ExtensionTable {
  const columns: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key) && columns.length < MAX_COLUMNS) columns.push(key);
    }
  }
  return {
    name,
    columns,
    rows: rows
      .slice(0, MAX_ROWS)
      .map((row) => columns.map((column) => cellText(column, row[column]) ?? "—")),
    truncated: rows.length > MAX_ROWS,
  };
}

function collect(name: string, value: unknown, view: Phase3ExtensionView, depth: number): void {
  if (Array.isArray(value)) {
    if (value.length === 0) return;
    if (value.every(isRecord)) {
      view.tables.push(tableFrom(name, value));
      return;
    }
    const items: string[] = [];
    for (const item of value.slice(0, MAX_ITEMS)) {
      const text = cellText(name, item);
      if (text !== null) items.push(text);
    }
    if (items.length > 0) {
      view.lists.push({ name, items, truncated: value.length > MAX_ITEMS });
    }
    return;
  }
  if (isRecord(value)) {
    if (depth >= 2) {
      const text = cellText(name, value);
      if (text !== null) view.summary.push({ key: name, value: text });
      return;
    }
    scalarEntries(value, name, view.summary);
    for (const [key, nested] of Object.entries(value)) {
      if (!isScalar(nested)) collect(name ? `${name}.${key}` : key, nested, view, depth + 1);
    }
    return;
  }
  const text = cellText(name, value);
  if (text !== null && name) view.summary.push({ key: name, value: text });
}

export function normalizePhase3ExtensionData(data: unknown): Phase3ExtensionView {
  const view: Phase3ExtensionView = { summary: [], provenance: [], tables: [], lists: [] };
  if (!isRecord(data)) {
    collect("", data, view, 0);
    return view;
  }

  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "provenance" && isRecord(value)) {
      scalarEntries(value, "", view.provenance);
    } else if (key === "summary" && isRecord(value)) {
      scalarEntries(value, "", view.summary);
      for (const [nestedKey, nested] of Object.entries(value)) {
        if (!isScalar(nested)) collect(nestedKey, nested, view, 1);
      }
    } else if (PROVENANCE_KEYS.has(key) && isScalar(value)) {
      const text = cellText(key, value);
      if (text !== null) view.provenance.push({ key, value: text });
    } else {
      rest[key] = value;
    }
  }
  // Top-level scalars first (the headline figures), then nested sections.
  scalarEntries(rest, "", view.summary);
  for (const [key, value] of Object.entries(rest)) {
    if (!isScalar(value)) collect(key, value, view, 1);
  }
  return view;
}
