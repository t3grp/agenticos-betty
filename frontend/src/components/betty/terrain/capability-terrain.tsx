"use client";

import { ChevronDown, RotateCcw, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/utils";
import { BettySegments } from "../betty-readiness-parts";
import styles from "./capability-terrain.module.css";
import {
  TERRAIN_ZOOM_STEP,
  createTerrainEngine,
  type TerrainController,
  type TerrainEngineConfig,
  type TerrainMode,
} from "./terrain-engine";
import {
  buildTerrainModel,
  isTerrainStepKey,
  stepSelection,
  terrainCellStats,
  type TerrainCellRef,
  type TerrainCellStats,
  type TerrainInput,
} from "./terrain-model";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const deltas = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const RAMP = [
  "var(--betty-chart-track)",
  "var(--betty-accent-200)",
  "var(--betty-accent-400)",
  "var(--betty-accent-500)",
  "var(--betty-accent-600)",
  "var(--betty-accent-700)",
];
const MODES = [
  { id: "2d", label: "2D" },
  { id: "3d", label: "3D" },
] as const;
const MUTED = "text-xs text-[var(--betty-text-muted)]";

/** Capability depth by proficiency level: a canvas grid or bar landscape, with a table under it. */
export function CapabilityTerrain({ rows }: { rows: readonly TerrainInput[] }) {
  const t = useTranslations("betty.readiness.terrain");
  const model = useMemo(
    () => buildTerrainModel(rows, (column, short) => t(`${short ? "short" : "levels"}.${column}`)),
    [rows, t],
  );
  const [mode, setMode] = useState<TerrainMode>("2d");
  const [selected, setSelected] = useState<TerrainCellRef | null>(null);
  const active = selected && selected.row < model.rows.length ? selected : null;
  const config = useMemo<TerrainEngineConfig>(
    () => ({
      model,
      mode,
      selected: active,
      onSelect: setSelected,
      describe: (cell) => {
        const { capability, level, value } = terrainCellStats(model, cell);
        return value === null
          ? t("cellUnknown", { capability, level })
          : t("cell", { capability, level, people: value });
      },
    }),
    [model, mode, active, t],
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const colorProbe = useRef<HTMLSpanElement>(null);
  const labelFontProbe = useRef<HTMLSpanElement>(null);
  const valueFontProbe = useRef<HTMLSpanElement>(null);
  const engine = useRef<TerrainController | null>(null);
  const latest = useRef(config);

  useEffect(() => {
    latest.current = config;
    engine.current?.configure(config);
  }, [config]);
  useEffect(() => {
    const created = createTerrainEngine(
      {
        canvas: canvas.current!,
        colorProbe: colorProbe.current!,
        labelFontProbe: labelFontProbe.current!,
        valueFontProbe: valueFontProbe.current!,
      },
      latest.current,
    );
    engine.current = created;
    return () => {
      created?.dispose();
      engine.current = null;
    };
  }, []);

  function reset() {
    setSelected(null);
    engine.current?.reset();
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    // A key press proves keyboard focus, so the slow turn pauses until the chart blurs.
    engine.current?.setFocusWithin(true);
    if (key === "+" || key === "=") engine.current?.zoom(TERRAIN_ZOOM_STEP);
    else if (key === "-" || key === "_") engine.current?.zoom(1 / TERRAIN_ZOOM_STEP);
    else if (key === "Escape") reset();
    else if (event.shiftKey && mode === "3d" && key.startsWith("Arrow"))
      engine.current?.orbit(
        key === "ArrowLeft" ? -0.12 : key === "ArrowRight" ? 0.12 : 0,
        key === "ArrowUp" ? 0.08 : key === "ArrowDown" ? -0.08 : 0,
      );
    else if (isTerrainStepKey(key)) setSelected((previous) => stepSelection(model, previous, key));
    else return;
    event.preventDefault();
  }

  return (
    <article className="betty-panel">
      <header>
        <div className="min-w-0 flex-1 basis-40">
          <h2>{t("title")}</h2>
          <p className="betty-panel-description max-w-[46ch]">{t("description")}</p>
        </div>
        <BettySegments
          label={t("view")}
          items={MODES}
          value={mode}
          onChange={(next) => {
            setSelected(null);
            setMode(next);
          }}
        />
      </header>
      <div className={styles.root}>
        <div className={styles.layout}>
          <div className="grid min-w-0 gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={MUTED}>{t(mode === "3d" ? "hint3d" : "hint2d")}</p>
              <div className="flex items-center gap-2">
                <TerrainButton
                  label={t("zoomOut")}
                  icon={ZoomOut}
                  onClick={() => engine.current?.zoom(1 / TERRAIN_ZOOM_STEP)}
                />
                <TerrainButton
                  label={t("zoomIn")}
                  icon={ZoomIn}
                  onClick={() => engine.current?.zoom(TERRAIN_ZOOM_STEP)}
                />
                <TerrainButton label={t("reset")} icon={RotateCcw} onClick={reset} />
              </div>
            </div>
            {/* The stage is one keyboard stop for a canvas: its cells have no elements of their own. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the arrow keys move between cells */}
            <div
              className={styles.stage}
              style={{ "--terrain-rows": model.rows.length } as CSSProperties}
              role="group"
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users reach the cells here
              tabIndex={0}
              aria-label={t("stage")}
              data-terrain-mode={mode}
              data-selected-cell={active ? `${active.row}:${active.column}` : ""}
              onKeyDown={onKeyDown}
              onFocus={(event) =>
                engine.current?.setFocusWithin(event.currentTarget.matches(":focus-visible"))
              }
              onBlur={() => engine.current?.setFocusWithin(false)}
            >
              <canvas
                ref={canvas}
                className={styles.canvas}
                role="img"
                aria-label={t("summary", { count: model.rows.length })}
              />
              <span ref={colorProbe} aria-hidden="true" className={styles.probe} />
              <span
                ref={labelFontProbe}
                aria-hidden="true"
                className={cn(styles.probe, "text-xs")}
              />
              <span
                ref={valueFontProbe}
                aria-hidden="true"
                className={cn(styles.probe, "text-xs font-semibold")}
              />
            </div>
            <TerrainLegend hasMissing={model.hasMissing} />
          </div>
          <TerrainDetail
            stats={active ? terrainCellStats(model, active) : null}
            onClear={() => setSelected(null)}
          />
        </div>
        <p role="status" className="sr-only">
          {active ? config.describe(active) : ""}
        </p>
        <details className="group rounded-[8px] border border-[var(--betty-border)]">
          <summary
            data-plain
            className="flex min-h-9 cursor-pointer list-none items-center justify-between px-3 text-[13px] pointer-coarse:min-h-11"
          >
            {t("rows", { count: model.rows.length })}
            <ChevronDown aria-hidden="true" size={16} className="group-open:rotate-180" />
          </summary>
          <div className="overflow-x-auto">
            <table className="betty-table">
              <caption className="sr-only">{t("table")}</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">
                    {t("capability")}
                  </th>
                  {model.columns.map((column) => (
                    <th key={column} scope="col" className="text-left">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model.rows.map((name, row) => (
                  <tr key={name}>
                    <th scope="row" className="text-left">
                      {name}
                    </th>
                    {model.values[row]!.map((value, column) => (
                      <td key={column}>{value === null ? t("unknown") : counts.format(value)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </article>
  );
}

function TerrainButton({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-[8px] border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] shadow-[var(--betty-shadow-card)] pointer-coarse:size-11"
    >
      <Icon aria-hidden="true" size={14} />
    </button>
  );
}

function TerrainLegend({ hasMissing }: { hasMissing: boolean }) {
  const t = useTranslations("betty.readiness.terrain");
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", MUTED)}>
      <span className="flex items-center gap-1.5">
        {t("fewer")}
        <span aria-hidden="true" className="flex gap-0.5">
          {RAMP.map((background) => (
            <span key={background} className="size-3 rounded-[4px]" style={{ background }} />
          ))}
        </span>
        {t("more")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-3 rounded-[4px] bg-[var(--betty-chart-2)]" />
        {t("unspecifiedKey")}
      </span>
      {hasMissing ? (
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-3 rounded-[4px] border border-dashed border-[var(--betty-border-strong)]"
          />
          {t("missingKey")}
        </span>
      ) : null}
    </div>
  );
}

function TerrainDetail({
  stats,
  onClear,
}: {
  stats: TerrainCellStats | null;
  onClear: () => void;
}) {
  const t = useTranslations("betty.readiness.terrain");
  const percent = (value: number | null) => (value === null ? "—" : `${value.toFixed(1)}%`);
  const delta = (value: number | null) => (value === null ? "—" : deltas.format(value));
  return (
    <div className="rounded-2xl bg-[var(--betty-page)] p-5">
      {stats ? (
        <div className="grid gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="grid min-w-0 gap-1">
              <h3 className="text-[13px] font-semibold">{stats.capability}</h3>
              <p className={MUTED}>{stats.level}</p>
            </div>
            <button type="button" className="text-[13px] font-medium" onClick={onClear}>
              {t("clear")}
            </button>
          </div>
          <div className="grid gap-1">
            <span className={cn(MUTED, "font-semibold")}>{t("headcount")}</span>
            <strong className="text-2xl font-semibold tabular-nums">
              {stats.value === null ? t("unknown") : counts.format(stats.value)}
            </strong>
          </div>
          <dl className="grid gap-2">
            {(
              [
                ["shareOfCapability", percent(stats.shareOfCapability)],
                [
                  stats.isUnspecified ? "shareOfUnspecified" : "shareOfLevel",
                  percent(stats.shareOfLevel),
                ],
                [
                  "rank",
                  stats.rank === null
                    ? "—"
                    : t("rankOf", { rank: stats.rank, count: stats.rankCount }),
                ],
                ["vsCapabilityAverage", delta(stats.vsCapabilityAverage)],
                ["vsLevelAverage", delta(stats.vsLevelAverage)],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="flex items-baseline justify-between gap-3">
                <dt className={cn(MUTED, "font-semibold")}>{t(key)}</dt>
                <dd className="text-[13px] tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <div className="grid gap-1">
          <h3 className="text-[13px] font-semibold">{t("selectTitle")}</h3>
          <p className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
            {t("selectHint")}
          </p>
        </div>
      )}
    </div>
  );
}
