import { subscribeToAppTheme } from "../data-flow/use-app-theme";
import { terrainTier, type TerrainCellRef, type TerrainModel } from "./terrain-model";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const formatCount = (value: number) => counts.format(value);

export type TerrainMode = "2d" | "3d";

export interface TerrainEngineConfig {
  model: TerrainModel;
  mode: TerrainMode;
  selected: TerrainCellRef | null;
  /** Reads a cell out for the hover box. */
  describe: (cell: TerrainCellRef) => string;
  /** Called from canvas pointer events: a cell on click, null on a click that hits nothing. */
  onSelect: (cell: TerrainCellRef | null) => void;
}

export interface TerrainEngineElements {
  canvas: HTMLCanvasElement;
  /** Hidden span; the engine sets its colour to var(--token) and reads the computed colour. */
  colorProbe: HTMLElement;
  /** Hidden span in the axis and row label font. */
  labelFontProbe: HTMLElement;
  /** Hidden span in the cell value and hover box font. */
  valueFontProbe: HTMLElement;
}

export interface TerrainController {
  configure(next: TerrainEngineConfig): void;
  /** Keyboard orbit (3D only; ignored in 2D). Radians, eased by the spring. */
  orbit(deltaYaw: number, deltaPitch: number): void;
  /** Screen-space pan in CSS pixels; immediate. */
  pan(deltaX: number, deltaY: number): void;
  /** Multiplies zoom; clamped to [0.55, 3.4]. */
  zoom(factor: number): void;
  /** Restores the current mode's default view; in 3D, spin may resume at once. */
  reset(): void;
  /** Topmost cell under a canvas-local point, or null. */
  hit(point: { x: number; y: number }): TerrainCellRef | null;
  /** The stage has keyboard focus (pauses spin; blur resumes 600 ms later). */
  setFocusWithin(focused: boolean): void;
  dispose(): void;
}

export const TERRAIN_ZOOM_STEP = 1.16;

const TOP = Math.PI / 2;
const PERSP = 0.8;
const VIEW_2D: Readonly<Camera> = { yaw: 0, pitch: TOP, zoom: 1, tx: 0, ty: 0, blend: 1 };
const VIEW_3D: Readonly<Camera> = { yaw: -0.6, pitch: PERSP, zoom: 1, tx: 0, ty: 0, blend: 0 };
const SPIN_RATE = 0.12;
const RESUME_DELAY_MS = 600;
const UNSPECIFIED_GAP = 0.5;
const BAR_MAX_HEIGHT = 4;
const BASE_HEIGHT = 0.08;
const ZOOM_MIN = 0.55;
const ZOOM_MAX = 3.4;
const PITCH_MIN = 0.3;
const PITCH_MAX = 1.4;
const FLY_ZOOM = 1.9;
const DRAG_THRESHOLD_PX = 4;
const SPRING_STIFFNESS = 155;
const SPRING_DAMPING = 24;
const TOP_GUTTER = 28;
const FIT_TOP_PAD = 8;
const FIT_SIDE_FRACTION = 0.08;
const FIT_SIDE_MAX = 96;
const LABEL_GAP_3D = 10;
const LABEL_MAX_3D = 160;
const LABEL_GUTTER_MAX = 240;
const MIN_CELL_2D = 28;
const CAMERA_KEYS = ["yaw", "pitch", "zoom", "tx", "ty", "blend"] as const;
const RAMP_TOKENS = [
  "--betty-chart-track",
  "--betty-accent-200",
  "--betty-accent-400",
  "--betty-accent-500",
  "--betty-accent-600",
  "--betty-accent-700",
  "--betty-accent-800",
] as const;

interface Point {
  x: number;
  y: number;
}

interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  tx: number;
  ty: number;
  /** 0 = 3D layout, 1 = 2D layout. Springs separately so orbiting never morphs the chart. */
  blend: number;
}

interface Hit {
  cell: TerrainCellRef;
  polygon: Point[];
}

interface Palette {
  ramp: string[];
  neutral: string;
  textPrimary: string;
  textSecondary: string;
  textOnDark: string;
  textOnLight: string;
  surface: string;
  border: string;
}

interface Drag {
  pointerId: number;
  x: number;
  y: number;
  originX: number;
  originY: number;
  moved: boolean;
  pan: boolean;
  touch: boolean;
}

interface View {
  t: number;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  cos: number;
  sin: number;
  sinPitch: number;
  cosPitch: number;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface EdgeSlot {
  x: number;
  y: number;
  maxWidth: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function sameCell(a: TerrainCellRef | null, b: TerrainCellRef | null) {
  if (a === null || b === null) return a === b;
  return a.row === b.row && a.column === b.column;
}

function pointInPolygon(point: Point, polygon: Point[]) {
  let inside = false;
  let j = polygon.length - 1;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

function overlaps(a: Rect, b: Rect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Canvas 2D terrain renderer with a finite spring loop. Rendering stops when the
 * stage is hidden, offscreen or settled; DPR is capped at two. Returns null when
 * the canvas has no 2D context so the caller can fall back.
 */
export function createTerrainEngine(
  elements: TerrainEngineElements,
  initial: TerrainEngineConfig,
): TerrainController | null {
  const { canvas, colorProbe, labelFontProbe, valueFontProbe } = elements;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ctx: CanvasRenderingContext2D = context;

  let config = initial;
  let width = 1;
  let height = 1;
  let leftGutter = 0;
  let fitScale = 1;
  let fitCy = 0;
  let labelSize = 12;
  let frame = 0;
  let last = 0;
  let visible = true;
  let disposed = false;
  let pointerInside = false;
  let focusWithin = false;
  let dragging = false;
  let resumeAt = 0;
  // `dragging` only feeds canSpin(). pointermove branches on `drag`, never on `dragging`.
  let drag: Drag | null = null;
  let hover: TerrainCellRef | null = null;
  let hits: Hit[] = [];
  let spinAttribute: boolean | null = null;
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = media.matches;
  const start = initial.mode === "2d" ? VIEW_2D : VIEW_3D;
  const current: Camera = { ...start };
  const goal: Camera = { ...start };
  const velocity: Camera = { yaw: 0, pitch: 0, zoom: 0, tx: 0, ty: 0, blend: 0 };
  let drawn: number[][] = [];
  let palette: Palette = {
    ramp: [],
    neutral: "",
    textPrimary: "",
    textSecondary: "",
    textOnDark: "",
    textOnLight: "",
    surface: "",
    border: "",
  };
  let labelFont = "";
  let valueFont = "";

  // ---- Geometry ----

  function colX(j: number) {
    const { model } = config;
    const bump = j === model.unspecifiedColumn ? UNSPECIFIED_GAP : 0;
    return j + bump - (model.columns.length - 1 + UNSPECIFIED_GAP) / 2;
  }

  function rowY(i: number) {
    return i - (config.model.rows.length - 1) / 2;
  }

  const valueAt = (i: number, j: number) => config.model.values[i]?.[j] ?? null;
  const drawnAt = (i: number, j: number) => drawn[i]?.[j] ?? 0;

  function targetHeight(i: number, j: number) {
    const { model } = config;
    const value = valueAt(i, j);
    if (j === model.unspecifiedColumn || value === null || model.max <= 0) return 0;
    return (value / model.max) * BAR_MAX_HEIGHT;
  }

  function view(): View {
    const { model } = config;
    const rows = model.rows.length;
    const columns = model.columns.length;
    const t = clamp(current.blend, 0, 1);
    const gridWidth = columns + UNSPECIFIED_GAP;
    // 3D: isotropic scale and centre from measureFit, so the grid and its bars are never clipped.
    const scale3d = fitScale;
    // 2D: separate x and y fits, so cells are wide rectangles.
    const sx2d = Math.min((width - leftGutter - 16) / (gridWidth + 0.2), 140);
    const sy2d = (height - TOP_GUTTER - 12) / (rows + 0.2);
    const sx = Math.max(1, scale3d + (sx2d - scale3d) * t) * current.zoom;
    const sy = Math.max(1, scale3d + (sy2d - scale3d) * t) * current.zoom;
    const cx = width / 2 + (t * (leftGutter - 16)) / 2;
    const cy3d = fitCy;
    const cy = cy3d + t * ((TOP_GUTTER + height - 12) / 2 - cy3d);
    return {
      t,
      sx,
      sy,
      cx,
      cy,
      cos: Math.cos(current.yaw),
      sin: Math.sin(current.yaw),
      sinPitch: Math.sin(current.pitch),
      cosPitch: Math.cos(current.pitch),
    };
  }

  function project(v: View, x: number, y: number, z: number): Point {
    const xr = x * v.cos - y * v.sin;
    const yr = x * v.sin + y * v.cos;
    return {
      x: v.cx + (xr - current.tx) * v.sx,
      y: v.cy + ((yr - current.ty) * v.sinPitch - z * v.cosPitch) * v.sy,
    };
  }

  function measureGutter() {
    const { model } = config;
    ctx.font = labelFont;
    const cap = Math.min(
      LABEL_GUTTER_MAX,
      Math.max(
        width * 0.3,
        width - 16 - (model.columns.length + UNSPECIFIED_GAP + 0.2) * MIN_CELL_2D,
      ),
    );
    let widest = 0;
    for (const name of model.rows) widest = Math.max(widest, ctx.measureText(name).width);
    const rowPitch = (height - TOP_GUTTER - 12) / (model.rows.length + 0.2);
    if (widest + 16 > cap && rowPitch >= wrapPitch()) {
      widest = 0;
      for (const name of model.rows) widest = Math.max(widest, linesWidth(splitLabel(name)));
    }
    leftGutter = Math.min(widest + 16, cap);
  }

  function measureFit() {
    const { model } = config;
    const rows = model.rows.length;
    const columns = model.columns.length;
    const sinP = Math.sin(PERSP);
    const cosP = Math.cos(PERSP);
    const radius = Math.hypot((columns + UNSPECIFIED_GAP) / 2, rows / 2);
    const below = radius * sinP;
    let above = radius * sinP + BASE_HEIGHT * cosP;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < columns; j++) {
        const h = targetHeight(i, j);
        if (h <= 0) continue;
        const reach = Math.hypot(Math.abs(colX(j)) + 0.5, Math.abs(rowY(i)) + 0.5);
        above = Math.max(above, reach * sinP + (h + BASE_HEIGHT) * cosP);
      }
    }
    const side = Math.min(FIT_SIDE_MAX, width * FIT_SIDE_FRACTION);
    const bottomPad = LABEL_GAP_3D + labelSize + 4;
    const roomX = Math.max(1, width - 2 * side);
    const roomY = Math.max(1, height - FIT_TOP_PAD - bottomPad);
    fitScale = Math.max(1, Math.min(roomX / (2 * radius), roomY / (above + below)));
    fitCy = FIT_TOP_PAD + (roomY - (above + below) * fitScale) / 2 + above * fitScale;
  }

  // ---- Colours and fonts ----

  function readColor(name: string) {
    colorProbe.style.setProperty("color", `var(${name})`);
    return getComputedStyle(colorProbe).color;
  }

  function readPalette() {
    palette = {
      ramp: RAMP_TOKENS.map((token) => readColor(token)),
      neutral: readColor("--betty-chart-2"),
      textPrimary: readColor("--betty-text"),
      textSecondary: readColor("--betty-text-muted"),
      textOnDark: "#ffffff",
      textOnLight: readColor("--betty-accent-950"),
      surface: readColor("--betty-surface"),
      border: readColor("--betty-border-strong"),
    };
  }

  function fontOf(element: HTMLElement) {
    const style = getComputedStyle(element);
    return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  }

  function readFonts() {
    labelFont = fontOf(labelFontProbe);
    valueFont = fontOf(valueFontProbe);
    labelSize = parseFloat(getComputedStyle(labelFontProbe).fontSize) || labelSize;
  }

  function colorsFor(isUnspecified: boolean, value: number, max: number) {
    if (isUnspecified)
      return { top: palette.neutral, side: palette.neutral, text: palette.surface };
    const tier = terrainTier(value, max);
    const top = palette.ramp[tier] ?? palette.neutral;
    const side =
      (tier === 0 ? palette.ramp[0] : palette.ramp[Math.min(tier + 1, 6)]) ?? palette.neutral;
    const text =
      tier >= 3 ? palette.textOnDark : tier >= 1 ? palette.textOnLight : palette.textPrimary;
    return { top, side, text };
  }

  // ---- Heights ----

  function resetHeights() {
    const { model } = config;
    drawn = model.values.map((row, i) => row.map((_, j) => (reduced ? targetHeight(i, j) : 0)));
  }

  function stepHeights(dt: number) {
    let moving = false;
    drawn.forEach((row, i) =>
      row.forEach((height, j) => {
        const target = targetHeight(i, j);
        const next = reduced ? target : height + (target - height) * Math.min(1, dt * 7);
        const settled = Math.abs(target - next) < 0.001;
        row[j] = settled ? target : next;
        if (!settled) moving = true;
      }),
    );
    return moving;
  }

  // ---- Paint ----

  function path(points: Point[]) {
    ctx.beginPath();
    points.forEach((point, index) =>
      index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y),
    );
    ctx.closePath();
  }

  function outline(points: Point[], selected: boolean) {
    path(points);
    ctx.strokeStyle = palette.textPrimary;
    ctx.lineWidth = selected ? 2 : 1.25;
    ctx.stroke();
  }

  function drawCell(v: View, half: number, i: number, j: number) {
    const { model } = config;
    const ref: TerrainCellRef = { row: i, column: j };
    const x = colX(j);
    const y = rowY(i);
    const isSelected = sameCell(config.selected, ref);
    const isHover = sameCell(hover, ref);
    const value = valueAt(i, j);
    ctx.font = valueFont;

    if (value === null) {
      const quad = [
        project(v, x - half, y - half, 0),
        project(v, x + half, y - half, 0),
        project(v, x + half, y + half, 0),
        project(v, x - half, y + half, 0),
      ];
      path(quad);
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      hits.push({ cell: ref, polygon: quad });
      if (isSelected || isHover) outline(quad, isSelected);
      if (v.t > 0.9) {
        const anchor = project(v, x, y, 0);
        ctx.fillStyle = palette.textSecondary;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("—", anchor.x, anchor.y);
      }
      return;
    }

    const colors = colorsFor(j === model.unspecifiedColumn, value, model.max);
    const h = drawnAt(i, j) * (1 - 0.96 * v.t) + BASE_HEIGHT;
    const a = project(v, x - half, y - half, h);
    const b = project(v, x + half, y - half, h);
    const c = project(v, x + half, y + half, h);
    const d = project(v, x - half, y + half, h);
    const topFace = [a, b, c, d];

    if (v.t < 0.97) {
      const a0 = project(v, x - half, y - half, 0);
      const b0 = project(v, x + half, y - half, 0);
      const c0 = project(v, x + half, y + half, 0);
      const d0 = project(v, x - half, y + half, 0);
      const faces = [
        { nx: 1, ny: 0, polygon: [b, b0, c0, c] },
        { nx: -1, ny: 0, polygon: [a, a0, d0, d] },
        { nx: 0, ny: 1, polygon: [d, d0, c0, c] },
        { nx: 0, ny: -1, polygon: [a, a0, b0, b] },
      ];
      for (const face of faces) {
        // Rotated normal's depth component: only faces turned toward the viewer.
        if (face.nx * v.sin + face.ny * v.cos <= 0) continue;
        path(face.polygon);
        ctx.fillStyle = colors.side;
        ctx.fill();
        hits.push({ cell: ref, polygon: face.polygon });
      }
    }

    path(topFace);
    ctx.fillStyle = colors.top;
    ctx.fill();
    hits.push({ cell: ref, polygon: topFace });
    if (isSelected || isHover) outline(topFace, isSelected);

    if (v.t > 0.9 && v.sy * 2 * half >= 16) {
      const text = formatCount(value);
      if (ctx.measureText(text).width <= v.sx * 2 * half - 4) {
        const anchor = project(v, x, y, h);
        ctx.fillStyle = colors.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, anchor.x, anchor.y);
      }
    }
  }

  function wrapPitch() {
    return 2 * labelSize + 4;
  }

  function linesWidth(lines: string[]) {
    return Math.max(...lines.map((line) => ctx.measureText(line).width));
  }

  /** Best two-line split at a space (minimises the longer line); [text] when no split helps. */
  function splitLabel(text: string): string[] {
    const words = text.split(" ");
    let best = [text];
    let bestWidth = ctx.measureText(text).width;
    for (let k = 1; k < words.length; k++) {
      const lines = [words.slice(0, k).join(" "), words.slice(k).join(" ")];
      const lineWidth = linesWidth(lines);
      if (lineWidth < bestWidth) {
        best = lines;
        bestWidth = lineWidth;
      }
    }
    return best;
  }

  /** All full names if every one fits its slot, else all short names. */
  function columnTexts(slots: number[]): readonly string[] {
    const { columns } = config.model;
    return columns.every((name, j) => ctx.measureText(name).width <= (slots[j] ?? 0))
      ? columns
      : config.model.shortColumns;
  }

  /** 3D label slot: LABEL_GAP_3D px outside a near edge, aligned away from the grid. */
  function edgeSlot(edge: Point, outward: Point, along: Point, spacing: number): EdgeSlot {
    const length = Math.hypot(outward.x, outward.y) || 1;
    const nx = outward.x / length;
    const ny = outward.y / length;
    const x = edge.x + nx * LABEL_GAP_3D;
    const y = edge.y + ny * LABEL_GAP_3D;
    if (Math.abs(nx) >= 0.5) {
      const right = nx < 0;
      return {
        x,
        y,
        maxWidth: Math.min(LABEL_MAX_3D, right ? x - 4 : width - x - 4),
        align: right ? "right" : "left",
        baseline: "middle",
      };
    }
    return {
      x,
      y,
      maxWidth: Math.min(LABEL_MAX_3D, Math.abs(along.x) * spacing - 6),
      align: "center",
      baseline: "top",
    };
  }

  function label(
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    align: CanvasTextAlign,
    baseline: CanvasTextBaseline,
    placed: Rect[],
  ) {
    if (maxWidth < 12) return;
    let shown = text;
    if (ctx.measureText(shown).width > maxWidth) {
      let keep = text.length - 1;
      while (keep > 0 && ctx.measureText(`${text.slice(0, keep)}…`).width > maxWidth) keep--;
      if (keep < 2) return;
      shown = `${text.slice(0, keep)}…`;
    }
    const textWidth = ctx.measureText(shown).width;
    const left = align === "center" ? x - textWidth / 2 : align === "right" ? x - textWidth : x;
    const top =
      baseline === "bottom" ? y - labelSize : baseline === "middle" ? y - labelSize / 2 : y;
    const box: Rect = { left, top, right: left + textWidth, bottom: top + labelSize };
    if (box.right < 0 || box.left > width || box.bottom < 0 || box.top > height) return;
    if (placed.some((other) => overlaps(other, box))) return;
    placed.push(box);
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(shown, x, y);
  }

  function drawLabels(v: View) {
    const { model } = config;
    const rows = model.rows.length;
    const columns = model.columns.length;
    const placed: Rect[] = [];
    ctx.font = labelFont;
    ctx.fillStyle = palette.textSecondary;

    if (v.t >= 0.5) {
      const slots = model.columns.map(
        (_, j) => (j === model.unspecifiedColumn ? 1 + UNSPECIFIED_GAP : 1) * v.sx - 2,
      );
      const texts = columnTexts(slots);
      for (let j = 0; j < columns; j++) {
        const p = project(v, colX(j), -rows / 2, 0);
        label(texts[j] ?? "", p.x, p.y - 6, slots[j] ?? 0, "center", "bottom", placed);
      }
      const maxWidth = leftGutter - 16;
      const offset = labelSize / 2 + 1;
      for (let i = 0; i < rows; i++) {
        const p = project(v, -(columns + UNSPECIFIED_GAP) / 2, rowY(i), 0);
        const name = model.rows[i] ?? "";
        const lines =
          ctx.measureText(name).width > maxWidth && v.sy >= wrapPitch() ? splitLabel(name) : [name];
        const [first = name, second] = lines;
        if (second !== undefined) {
          label(first, p.x - 8, p.y - offset, maxWidth, "right", "middle", placed);
          label(second, p.x - 8, p.y + offset, maxWidth, "right", "middle", placed);
        } else label(name, p.x - 8, p.y, maxWidth, "right", "middle", placed);
      }
      return;
    }

    // 3D: labels sit LABEL_GAP_3D px outside the near edges, aligned away from the grid.
    const halfW = (columns + UNSPECIFIED_GAP) / 2;
    const halfH = rows / 2;
    const es = v.sin >= 0 ? 1 : -1;
    const ey = v.cos >= 0 ? 1 : -1;
    const origin = project(v, 0, 0, 0);
    const ux = project(v, 1, 0, 0);
    const uy = project(v, 0, 1, 0);
    const xUnit = { x: ux.x - origin.x, y: ux.y - origin.y };
    const yUnit = { x: uy.x - origin.x, y: uy.y - origin.y };
    const rowOut = { x: es * xUnit.x, y: es * xUnit.y };
    const columnOut = { x: ey * yUnit.x, y: ey * yUnit.y };
    for (let i = 0; i < rows; i++) {
      const slot = edgeSlot(project(v, es * halfW, rowY(i), 0), rowOut, yUnit, 1);
      label(model.rows[i] ?? "", slot.x, slot.y, slot.maxWidth, slot.align, slot.baseline, placed);
    }
    const columnSlots = model.columns.map((_, j) =>
      edgeSlot(
        project(v, colX(j), ey * halfH, 0),
        columnOut,
        xUnit,
        j === model.unspecifiedColumn ? 1 + UNSPECIFIED_GAP : 1,
      ),
    );
    const columnNames = columnTexts(columnSlots.map((slot) => slot.maxWidth));
    columnSlots.forEach((slot, j) =>
      label(columnNames[j] ?? "", slot.x, slot.y, slot.maxWidth, slot.align, slot.baseline, placed),
    );
  }

  function drawTooltip(v: View) {
    const hovered = hover;
    if (hovered === null || drag !== null) return;
    const { model } = config;
    const r = hovered.row;
    const c = hovered.column;
    const value = valueAt(r, c);
    const text = config.describe(hovered);
    ctx.font = valueFont;
    const w = ctx.measureText(text).width + 16;
    const h = 26;
    const z =
      value === null || c === model.unspecifiedColumn
        ? BASE_HEIGHT
        : drawnAt(r, c) * (1 - 0.96 * v.t) + BASE_HEIGHT;
    const anchor = project(v, colX(c), rowY(r), z);
    const left = clamp(anchor.x - w / 2, 4, Math.max(4, width - w - 4));
    const top = clamp(anchor.y - h - 10, 4, Math.max(4, height - h - 4));

    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(left, top, w, h, 8);
    else ctx.rect(left, top, w, h);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = palette.textPrimary;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left + 8, top + h / 2);
  }

  function paint() {
    ctx.clearRect(0, 0, width, height);
    hits = [];
    const { model } = config;
    if (model.rows.length === 0) return;
    const v = view();
    const half = 0.46 + 0.03 * v.t;
    const order: { i: number; j: number; depth: number }[] = [];
    for (let i = 0; i < model.rows.length; i++) {
      for (let j = 0; j < model.columns.length; j++) {
        order.push({ i, j, depth: colX(j) * v.sin + rowY(i) * v.cos });
      }
    }
    // Painter's algorithm: far first, near last.
    order.sort((a, b) => a.depth - b.depth || a.i - b.i || a.j - b.j);
    for (const entry of order) drawCell(v, half, entry.i, entry.j);
    drawLabels(v);
    drawTooltip(v);
  }

  // ---- Loop, spring, spin and pause ----

  function canSpin() {
    return (
      config.mode === "3d" &&
      !reduced &&
      !pointerInside &&
      !dragging &&
      config.selected === null &&
      !focusWithin
    );
  }

  function wake() {
    if (!disposed && visible && !document.hidden && !frame) {
      last = 0;
      frame = requestAnimationFrame(tick);
    }
  }

  function stepCamera(dt: number) {
    let moving = false;
    for (const key of CAMERA_KEYS) {
      if (reduced) {
        current[key] = goal[key];
        velocity[key] = 0;
        continue;
      }
      const acceleration =
        (goal[key] - current[key]) * SPRING_STIFFNESS - velocity[key] * SPRING_DAMPING;
      velocity[key] += acceleration * dt;
      current[key] += velocity[key] * dt;
      if (Math.abs(goal[key] - current[key]) > 0.0008 || Math.abs(velocity[key]) > 0.002)
        moving = true;
      else {
        current[key] = goal[key];
        velocity[key] = 0;
      }
    }
    return moving;
  }

  function tick(now: number) {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    const spinning = canSpin() && now >= resumeAt;
    if (spinning) {
      current.yaw += dt * SPIN_RATE;
      goal.yaw += dt * SPIN_RATE;
    }
    if (spinning !== spinAttribute) {
      canvas.dataset.spinning = String(spinning);
      spinAttribute = spinning;
    }
    const cameraMoving = stepCamera(dt);
    const heightsMoving = stepHeights(dt);
    paint();
    const waiting = canSpin() && now < resumeAt; // keep ticking until spin resumes
    if (spinning || cameraMoving || heightsMoving || waiting) frame = requestAnimationFrame(tick);
  }

  // ---- Camera operations ----

  function wrapYaw() {
    const turn = Math.round(current.yaw / (2 * Math.PI)) * 2 * Math.PI;
    current.yaw -= turn;
    goal.yaw -= turn;
  }

  // Translation is stored in view space, so it must be recomputed whenever yaw changes.
  function aim(cell: TerrainCellRef) {
    const x = colX(cell.column);
    const y = rowY(cell.row);
    const c = Math.cos(goal.yaw);
    const s = Math.sin(goal.yaw);
    goal.tx = x * c - y * s;
    goal.ty = x * s + y * c;
  }

  function fly(cell: TerrainCellRef) {
    aim(cell);
    goal.zoom = FLY_ZOOM;
  }

  function orbitGoal(deltaYaw: number, deltaPitch: number) {
    goal.yaw += deltaYaw;
    goal.pitch = clamp(goal.pitch + deltaPitch, PITCH_MIN, PITCH_MAX);
    // Re-aim without touching zoom, so a user zoom survives an orbit.
    if (config.mode === "3d" && config.selected) aim(config.selected);
  }

  // Drag orbit: direct manipulation, so the camera jumps to the goal.
  function orbitNow(deltaYaw: number, deltaPitch: number) {
    if (config.mode === "2d") return;
    orbitGoal(deltaYaw, deltaPitch);
    current.yaw = goal.yaw;
    current.pitch = goal.pitch;
    velocity.yaw = 0;
    velocity.pitch = 0;
    // Snap the translation only when a cell is held, so an unselected drag leaves a deselect spring alone.
    if (config.selected) {
      current.tx = goal.tx;
      current.ty = goal.ty;
      velocity.tx = 0;
      velocity.ty = 0;
    }
    wake();
  }

  // Keyboard orbit: the spring eases the camera to the goal.
  function orbit(deltaYaw: number, deltaPitch: number) {
    if (config.mode === "2d") return;
    orbitGoal(deltaYaw, deltaPitch);
    wake();
  }

  function panNow(dx: number, dy: number) {
    const v = view();
    goal.tx -= dx / v.sx;
    goal.ty -= dy / (v.sy * Math.max(0.2, Math.sin(current.pitch)));
    current.tx = goal.tx;
    current.ty = goal.ty;
    velocity.tx = 0;
    velocity.ty = 0;
    wake();
  }

  function zoomBy(factor: number) {
    goal.zoom = clamp(goal.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    wake();
  }

  function reset() {
    wrapYaw();
    Object.assign(goal, config.mode === "2d" ? VIEW_2D : VIEW_3D);
    if (config.mode === "3d") resumeAt = 0;
    hover = null;
    wake();
  }

  function setFocusWithin(focused: boolean) {
    focusWithin = focused;
    if (!focused) resumeAt = performance.now() + RESUME_DELAY_MS;
    wake();
  }

  function configure(next: TerrainEngineConfig) {
    const prev = config;
    config = next;
    if (next.model !== prev.model) {
      resetHeights();
      measureGutter();
      measureFit();
      hover = null;
    }
    if (next.mode !== prev.mode) {
      wrapYaw();
      Object.assign(goal, next.mode === "2d" ? VIEW_2D : VIEW_3D);
      if (next.mode === "3d") resumeAt = 0;
    } else if (next.mode === "3d" && !sameCell(next.selected, prev.selected)) {
      if (next.selected) fly(next.selected);
      else {
        goal.zoom = 1;
        goal.tx = 0;
        goal.ty = 0;
      }
    }
    wake();
  }

  function hitTest(point: Point): TerrainCellRef | null {
    for (let index = hits.length - 1; index >= 0; index--) {
      const hit = hits[index]!;
      if (pointInPolygon(point, hit.polygon)) return hit.cell;
    }
    return null;
  }

  // ---- Size, theme and visibility ----

  function size() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    measureGutter();
    measureFit();
    wake();
  }

  function onTheme() {
    readPalette();
    readFonts();
    measureGutter();
    measureFit();
    wake();
  }

  function onVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else wake();
  }

  function onMotion() {
    reduced = media.matches;
    wake();
  }

  // ---- Pointer and wheel ----

  function localPoint(event: MouseEvent): Point {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function onPointerEnter() {
    pointerInside = true;
    wake();
  }

  function onPointerLeave() {
    pointerInside = false;
    hover = null;
    resumeAt = performance.now() + RESUME_DELAY_MS;
    wake();
  }

  function onContextMenu(event: MouseEvent) {
    event.preventDefault();
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2) return;
    // One gesture at a time: a second finger must not take over the drag.
    if (drag !== null) return;
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      originX: event.clientX,
      originY: event.clientY,
      moved: false,
      pan: config.mode === "2d" || event.shiftKey || event.button === 2,
      touch: event.pointerType === "touch",
    };
    if (event.pointerType !== "touch") canvas.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    if (drag !== null) {
      if (event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const totalX = event.clientX - drag.originX;
      const totalY = event.clientY - drag.originY;
      // Touch: a mostly vertical swipe belongs to the page, so release the gesture.
      if (drag.touch && !drag.moved && Math.abs(totalY) > Math.abs(totalX) + 4) {
        drag = null;
        return;
      }
      if (!drag.moved && Math.hypot(totalX, totalY) > DRAG_THRESHOLD_PX) {
        drag.moved = true;
        dragging = true;
        if (drag.touch) canvas.setPointerCapture(event.pointerId);
      }
      if (drag.moved) {
        // Touch: 2D pans sideways (pan-y leaves vertical motion to the page); 3D orbits yaw.
        if (drag.touch) {
          if (config.mode === "2d") panNow(dx, 0);
          else orbitNow(dx * 0.008, 0);
        } else if (drag.pan) panNow(dx, dy);
        else orbitNow(dx * 0.008, dy * 0.006);
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      return;
    }
    const cell = hitTest(localPoint(event));
    if (!sameCell(cell, hover)) {
      hover = cell;
      wake();
    }
  }

  function onPointerUp(event: PointerEvent) {
    // Lifts from pointers that do not own the drag (a second finger) are ignored.
    if (drag !== null && event.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;
    dragging = false;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (finished !== null && !finished.moved) config.onSelect(hitTest(localPoint(event)));
    wake();
  }

  function onPointerCancel(event: PointerEvent) {
    if (drag !== null && event.pointerId !== drag.pointerId) return;
    drag = null;
    dragging = false;
    wake();
  }

  function onWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomBy(Math.exp(-event.deltaY * 0.002));
  }

  const wheelOptions: AddEventListenerOptions = { passive: false };

  // ---- Initialisation ----

  readPalette();
  readFonts();
  resetHeights();
  size();

  const resize = new ResizeObserver(size);
  resize.observe(canvas);

  const intersection = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      visible = entry.isIntersecting;
      if (!visible) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else wake();
    }
  });
  intersection.observe(canvas);

  document.addEventListener("visibilitychange", onVisibility);
  media.addEventListener("change", onMotion);
  const unsubscribeTheme = subscribeToAppTheme(onTheme);
  document.fonts.ready.then(() => {
    if (!disposed) onTheme();
  });

  canvas.addEventListener("pointerenter", onPointerEnter);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("wheel", onWheel, wheelOptions);

  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    frame = 0;
    resize.disconnect();
    intersection.disconnect();
    unsubscribeTheme();
    document.removeEventListener("visibilitychange", onVisibility);
    media.removeEventListener("change", onMotion);
    canvas.removeEventListener("pointerenter", onPointerEnter);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("contextmenu", onContextMenu);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("wheel", onWheel, wheelOptions);
    canvas.removeAttribute("data-spinning");
  }

  const controller: TerrainController = {
    configure,
    orbit,
    pan: panNow,
    zoom: zoomBy,
    reset,
    hit: hitTest,
    setFocusWithin,
    dispose,
  };
  return controller;
}
