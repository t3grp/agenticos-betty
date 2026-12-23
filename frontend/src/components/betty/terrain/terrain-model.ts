/** Capability by proficiency level. Ported from betty-next; withheld cells read as unknown, not zero. */
const LEVELS = ["beginner", "intermediate", "advanced", "expert", "master"] as const;
export const TERRAIN_COLUMNS = [...LEVELS, "unspecified"] as const;
export type TerrainColumn = (typeof TERRAIN_COLUMNS)[number];
/** Colour tiers above zero. */
const TERRAIN_TIERS = 5;
const MAX_ROWS = 12;

export type TerrainInput = { capability: string; level: string; people: number | null };
export type TerrainCellRef = { row: number; column: number };
export type TerrainModel = {
  rows: string[];
  columns: string[];
  shortColumns: string[];
  /** Index of the Unspecified column, which sits apart and is not on the colour scale. */
  unspecifiedColumn: number;
  /** null = withheld or not reported. */
  values: (number | null)[][];
  /** Cells of every capability, also those past the listed rows; level shares and ranks cover them. */
  allValues: (number | null)[][];
  /** Largest visible value in the five level columns. */
  max: number;
  hasMissing: boolean;
};

const known = (values: readonly (number | null)[]) =>
  values.filter((value): value is number => value !== null);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : null);

/** One withheld row withholds its whole cell: the rest alone would read as the full count. */
export function buildTerrainModel(
  input: readonly TerrainInput[],
  columnLabel: (column: TerrainColumn, short: boolean) => string,
): TerrainModel {
  const byCapability = new Map<string, (number | null | undefined)[]>();
  for (const { capability, level, people } of input) {
    const cells = byCapability.get(capability) ?? TERRAIN_COLUMNS.map(() => undefined);
    const found = LEVELS.findIndex((name) => name === level.toLowerCase());
    const column = found === -1 ? LEVELS.length : found;
    const current = cells[column];
    cells[column] = people === null || current === null ? null : (current ?? 0) + people;
    byCapability.set(capability, cells);
  }
  const ranked = [...byCapability]
    .map(([capability, cells]) => ({ capability, values: cells.map((cell) => cell ?? null) }))
    .sort((a, b) => sum(known(b.values)) - sum(known(a.values)));
  const listed = ranked.slice(0, MAX_ROWS);
  const values = listed.map((row) => row.values);
  return {
    rows: listed.map((row) => row.capability),
    columns: TERRAIN_COLUMNS.map((column) => columnLabel(column, false)),
    shortColumns: TERRAIN_COLUMNS.map((column) => columnLabel(column, true)),
    unspecifiedColumn: LEVELS.length,
    values,
    allValues: ranked.map((row) => row.values),
    max: Math.max(0, ...values.flatMap((row) => known(row.slice(0, LEVELS.length)))),
    hasMissing: values.some((row) => row.includes(null)),
  };
}

/** 0 for zero, then 1 to 5 by share of the largest cell. */
export function terrainTier(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.min(TERRAIN_TIERS, Math.ceil((value / max) * TERRAIN_TIERS));
}

/** Shares need every cell of the row or column: a share of the visible part would be wrong. */
export function terrainCellStats(model: TerrainModel, cell: TerrainCellRef) {
  const row = model.values[cell.row] ?? [];
  const column = model.allValues.map((values) => values[cell.column] ?? null);
  const levels = known(
    model.allValues.flatMap((values) => values.slice(0, model.unspecifiedColumn)),
  );
  const value = row[cell.column] ?? null;
  const ranked = value !== null && cell.column !== model.unspecifiedColumn;
  const share = (cells: (number | null)[]) => {
    const whole = cells.includes(null) ? 0 : sum(known(cells));
    return value === null || whole <= 0 ? null : (value / whole) * 100;
  };
  const versus = (average: number | null) => (ranked && average !== null ? value - average : null);
  return {
    capability: model.rows[cell.row] ?? "",
    level: model.columns[cell.column] ?? "",
    value,
    isUnspecified: cell.column === model.unspecifiedColumn,
    shareOfCapability: share(row),
    shareOfLevel: share(column),
    rank: ranked ? 1 + levels.filter((other) => other > value).length : null,
    rankCount: levels.length,
    vsCapabilityAverage: versus(mean(known(row.slice(0, model.unspecifiedColumn)))),
    vsLevelAverage: versus(mean(known(column))),
  };
}
export type TerrainCellStats = ReturnType<typeof terrainCellStats>;

const STEPS: Record<string, readonly [row: number, column: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  Home: [0, -Infinity],
  End: [0, Infinity],
};
export const isTerrainStepKey = (key: string) => key in STEPS;

/** Keyboard move: the first press selects the first cell; the edges stop it. */
export function stepSelection(
  model: TerrainModel,
  current: TerrainCellRef | null,
  key: string,
): TerrainCellRef | null {
  if (!current) return model.rows.length ? { row: 0, column: 0 } : null;
  const [rows, columns] = STEPS[key] ?? [0, 0];
  const within = (value: number, count: number) => Math.min(count - 1, Math.max(0, value));
  return {
    row: within(current.row + rows, model.rows.length),
    column: within(current.column + columns, model.columns.length),
  };
}
