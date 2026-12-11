import { BettyTableError, readBettyRows, type BettyRow } from "./tables-source";
import { isMissingBettyTable } from "./native-aggregate";

/**
 * The Executive's AI Maturity and AI First tabs, read from `agg_m1_ai_reference`
 * (PG01b; see betty-docs/betty/dashboard-tables.md for the row kinds).
 *
 * The aggregate projects only part of each source dataset: the maturity
 * dimensions keep key/trend/confidence/currentLevel/priorityGap (the per-dimension
 * note, SG insight and tags are not projected); the AI-first statements keep
 * q/betty/dim/confidence/gap/sources (the confidence band, problem, internal and
 * external sources, triangulation and good-answer lists are not projected); the
 * AI-insights columns keep titles, metric values, list items, bars, headlines,
 * dumbbell steps and programmes (metric detail, headline bodies and the
 * learners/active-tool-users/insight/sources-note fields are not projected).
 * What is not projected is pending, not reconstructed — see port-notes-a.md.
 */

// The rubric framework (names, level descriptors) stays in code in betty-next
// (`components/betty/modules/data/ai-maturity-rubric.ts`, RUB-2, 9 dimensions x
// 5 levels). Only stable keys and level tags are needed here; the 180 level
// indicators are not ported. Display names live in the gated `betty` catalog.
export const AI_MATURITY_RUBRIC = [
  { key: "literacy" },
  { key: "fluency" },
  { key: "adoption" },
  { key: "trust" },
  { key: "teaming" },
  { key: "learning" },
  { key: "reinvention" },
  { key: "evp" },
  { key: "culture" },
] as const;

export type MaturityDimensionKey = (typeof AI_MATURITY_RUBRIC)[number]["key"];
export type MaturityDimensionNames = Partial<Record<MaturityDimensionKey, string>>;

/** Build a name map from the gated catalog without storing display text in code. */
export function buildMaturityRubricNames(
  nameForKey: (key: MaturityDimensionKey) => string,
): MaturityDimensionNames {
  const names: MaturityDimensionNames = {};
  for (const { key } of AI_MATURITY_RUBRIC) names[key] = nameForKey(key);
  return names;
}

// Stable keys resolve to display names in the gated `betty` catalog.
export const MATURITY_LEVEL_ORDER = [
  "nascent",
  "developing",
  "scaling",
  "advanced",
  "leader",
] as const;

export type MaturityLevelKey = (typeof MATURITY_LEVEL_ORDER)[number];

export type MaturityTrend = "up" | "flat" | "down";
export type MaturityConfidence = "Low" | "Medium" | "High";

export type AiMaturityDimension = {
  key: MaturityDimensionKey;
  level: number;
  levelTag: MaturityLevelKey;
  trend: MaturityTrend | null;
  confidence: MaturityConfidence | null;
  priorityGap: boolean;
};

export type MaturityPosture = {
  overall: number;
  overallTag: MaturityLevelKey;
  bottom: number;
  top: number;
  uneven: boolean;
  strengths: AiMaturityDimension[];
  watch: AiMaturityDimension[];
};

export type AiFirstStatement = {
  num: string;
  question: string;
  /** Betty AI score key (e.g. `ai_literacy_score`), not display text; the source UI does not render it. */
  betty: string;
  dimension: string;
  dimensionKey: MaturityDimensionKey | null;
  confidence: number | null;
  gap: boolean;
  sources: "int" | "ext" | "both" | null;
};

export type AiInsightsColumn = {
  key: string;
  title: string;
  listTitle: string;
  metrics: { label: string; value: string }[];
  list: string[];
  bars: { label: string; text: string; value: number | null }[];
};

export type AiInsights = {
  columns: AiInsightsColumn[];
  working: string[];
  fixing: string[];
  dumbbell: { name: string; label: string; pct: number | null; note: string }[];
  literacy: { label: string; value: number | null }[];
  fluency: { label: string; value: number | null }[];
};

export type ExecutiveAiData = {
  maturity: { dimensions: AiMaturityDimension[]; posture: MaturityPosture } | null;
  aiFirst: { statements: AiFirstStatement[]; scope: string } | null;
  insights: AiInsights | null;
  refreshedAt: string | null;
  isEstimate: boolean;
};

const AI_REFERENCE_COLUMNS = [
  "country_code",
  "dataset_key",
  "row_kind",
  "row_key",
  "group_key",
  "label",
  "code",
  "text_value",
  "number_value",
  "flag_value",
  "note",
  "is_estimate",
  "refreshed_at",
] as const;

/** The aggregate holds at most 1,000 rows across countries; refuse more, never truncate. */
const MAX_ROWS = 1000;
const PAGE_SIZE = 100;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function flag(value: unknown): boolean {
  return value === true || value === "true";
}

function trend(value: unknown): MaturityTrend | null {
  return value === "up" || value === "flat" || value === "down" ? value : null;
}

function confidence(value: unknown): MaturityConfidence | null {
  return value === "Low" || value === "Medium" || value === "High" ? value : null;
}

function sources(value: unknown): "int" | "ext" | "both" | null {
  return value === "int" || value === "ext" || value === "both" ? value : null;
}

/**
 * Overall posture, strengths and watch-list, as betty-next's `postureCards`
 * (`executive-ai-maturity.tsx`): the mean level rounded, strengths at the top
 * level, watch at the bottom. Dimensions the rubric does not name are dropped,
 * as the source drops them.
 */
export function buildMaturityPosture(dimensions: AiMaturityDimension[]): MaturityPosture {
  const levels = dimensions.map((row) => row.level);
  const top = Math.max(...levels);
  const bottom = Math.min(...levels);
  const overall = Math.min(
    5,
    Math.max(1, Math.round(levels.reduce((a, b) => a + b, 0) / levels.length)),
  );
  return {
    overall,
    overallTag: MATURITY_LEVEL_ORDER[overall - 1] ?? "nascent",
    bottom,
    top,
    uneven: top - bottom >= 2,
    strengths: top === bottom ? [] : dimensions.filter((row) => row.level === top),
    watch: top === bottom ? [] : dimensions.filter((row) => row.level === bottom),
  };
}

/** Resolve a source dimension label to its stable key; unknown labels remain data. */
export function maturityDimensionKey(
  dim: string,
  names: MaturityDimensionNames,
): MaturityDimensionKey | null {
  const label = dim.trim().toLowerCase();
  const match = AI_MATURITY_RUBRIC.find(({ key }) => {
    const name = names[key]?.trim().toLowerCase();
    return name !== undefined && (name === label || name.startsWith(`${label} `));
  });
  return match?.key ?? null;
}

function buildMaturity(rows: BettyRow[]): ExecutiveAiData["maturity"] {
  const dimensions: AiMaturityDimension[] = [];
  for (const row of rows) {
    // The maturity assessment is Singapore data (source: ACTIVE_DASHBOARD_COUNTRY).
    if (text(row.country_code) !== "SG") continue;
    if (row.dataset_key !== "m1.ai-maturity-assessment" || row.row_kind !== "dimension") continue;
    const rubric = AI_MATURITY_RUBRIC.find((item) => item.key === text(row.label));
    const level = num(row.number_value);
    if (!rubric || level === null || !Number.isInteger(level) || level < 1 || level > 5) continue;
    dimensions.push({
      key: rubric.key,
      level,
      levelTag: MATURITY_LEVEL_ORDER[level - 1] ?? "nascent",
      trend: trend(row.code),
      confidence: confidence(row.text_value),
      priorityGap: flag(row.flag_value),
    });
  }
  if (dimensions.length === 0) return null;
  dimensions.sort((a, b) => {
    const ra = AI_MATURITY_RUBRIC.findIndex((item) => item.key === a.key);
    const rb = AI_MATURITY_RUBRIC.findIndex((item) => item.key === b.key);
    return ra - rb;
  });
  return { dimensions, posture: buildMaturityPosture(dimensions) };
}

function buildAiFirst(
  rows: BettyRow[],
  names: MaturityDimensionNames,
): ExecutiveAiData["aiFirst"] {
  // The questions are region-wide (SEA): prefer the SEA rows, and only fall
  // back to whatever scope the import holds when there are no SEA rows.
  const sea = rows.filter((row) => text(row.country_code) === "SEA");
  const scoped = sea.length ? sea : rows;
  const statements: AiFirstStatement[] = [];
  let scope = "";
  for (const row of scoped) {
    if (row.dataset_key !== "m1.ai-first-questions" || row.row_kind !== "statement") continue;
    if (text(row.label) === "") continue;
    scope = text(row.country_code) || scope;
    const dimension = text(row.text_value);
    statements.push({
      num: text(row.row_key),
      question: text(row.label),
      betty: text(row.code),
      dimension,
      dimensionKey: maturityDimensionKey(dimension, names),
      confidence: num(row.number_value),
      gap: flag(row.flag_value),
      sources: sources(row.note),
    });
  }
  if (statements.length === 0) return null;
  statements.sort((a, b) => a.num.localeCompare(b.num));
  return { statements, scope };
}

function buildAiInsights(rows: BettyRow[]): AiInsights | null {
  const columns = new Map<string, AiInsightsColumn>();
  const working: string[] = [];
  const fixing: string[] = [];
  const dumbbell: AiInsights["dumbbell"] = [];
  const literacy: AiInsights["literacy"] = [];
  const fluency: AiInsights["fluency"] = [];
  const column = (key: string): AiInsightsColumn => {
    const found = columns.get(key);
    if (found) return found;
    const created: AiInsightsColumn = {
      key,
      title: "",
      listTitle: "",
      metrics: [],
      list: [],
      bars: [],
    };
    columns.set(key, created);
    return created;
  };
  for (const row of rows) {
    // The AI-insights columns are Singapore data, like the maturity assessment.
    if (text(row.country_code) !== "SG") continue;
    if (row.dataset_key !== "m1.ai-insights") continue;
    const group = text(row.group_key);
    if (row.row_kind === "column") {
      const entry = column(group || text(row.row_key));
      entry.title = text(row.label);
      entry.listTitle = text(row.text_value);
    } else if (row.row_kind === "metric") {
      column(group).metrics.push({ label: text(row.label), value: text(row.text_value) });
    } else if (row.row_kind === "list_item") {
      column(group).list.push(text(row.label));
    } else if (row.row_kind === "bar") {
      // A missing value stays null: a zero would read as a measured figure.
      column(group).bars.push({
        label: text(row.label),
        text: text(row.text_value),
        value: num(row.number_value),
      });
    } else if (row.row_kind === "headline") {
      if (group === "working") working.push(text(row.label));
      else if (group === "fixing") fixing.push(text(row.label));
    } else if (row.row_kind === "dumbbell") {
      dumbbell.push({
        name: text(row.label),
        label: text(row.text_value),
        pct: num(row.number_value),
        note: text(row.note),
      });
    } else if (row.row_kind === "programme") {
      const entry = { label: text(row.label), value: num(row.number_value) };
      if (group === "literacy") literacy.push(entry);
      else if (group === "fluency") fluency.push(entry);
    }
  }
  const kept = [...columns.values()].filter((entry) => entry.title !== "");
  if (kept.length === 0 && working.length === 0 && fixing.length === 0 && dumbbell.length === 0) {
    return null;
  }
  return { columns: kept, working, fixing, dumbbell, literacy, fluency };
}

/** Rows of `agg_m1_ai_reference`, newest `refreshed_at` stamp only (per dashboard-tables.md). */
export function buildExecutiveAiData(
  rows: BettyRow[],
  names: MaturityDimensionNames = {},
): ExecutiveAiData {
  const stamps = rows.map((row) => text(row.refreshed_at)).filter((value) => value !== "");
  const newest = stamps.length ? (stamps.sort().at(-1) ?? null) : null;
  const current = newest === null ? rows : rows.filter((row) => text(row.refreshed_at) === newest);
  return {
    maturity: buildMaturity(current),
    aiFirst: buildAiFirst(current, names),
    insights: buildAiInsights(current),
    refreshedAt: newest,
    isEstimate: current.some((row) => flag(row.is_estimate)),
  };
}

/**
 * Reads the AI reference aggregate. Null means the table is not imported yet,
 * and the views show their unavailable state.
 */
export async function fetchBettyExecutiveAi(
  names: MaturityDimensionNames,
): Promise<ExecutiveAiData | null> {
  try {
    const rows: BettyRow[] = [];
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const page = await readBettyRows("agg_m1_ai_reference", {
        columns: [...AI_REFERENCE_COLUMNS],
        limit: PAGE_SIZE,
        skip,
      });
      if (skip >= MAX_ROWS) {
        // One page past the bound: any row here means the aggregate holds
        // more than MAX_ROWS rows, so refuse rather than truncate. Exactly
        // MAX_ROWS rows is legitimate and reads cleanly.
        if (page.length > 0) {
          // i18n-exempt: internal diagnostic, rendered through the translated query error.
          throw new BettyTableError('"agg_m1_ai_reference" exceeds the Tables paging bound');
        }
        break;
      }
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
    return buildExecutiveAiData(rows, names);
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    throw error;
  }
}
