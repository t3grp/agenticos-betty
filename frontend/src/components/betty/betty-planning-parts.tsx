"use client";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { isReleasedBettyTable } from "@/lib/betty/people-disclosure";
import "./betty-planning.css";

/** The policy line while the planning figures are withheld, otherwise null. */
export function usePlanningWithheld(): string | null {
  const t = useTranslations("betty.state");
  return isReleasedBettyTable("agg_planning_native") ? null : t("withheld");
}

/** One line for a panel that is not the page's subject: its name and why it is empty. */
export function BettyStateRow({
  title,
  planned = false,
  children,
}: {
  title: string;
  planned?: boolean;
  children?: ReactNode;
}) {
  return (
    <div role="status" className="betty-state-row" data-planned={planned || undefined}>
      <strong>{title}</strong>
      {children ? <span>{children}</span> : null}
    </div>
  );
}

/** The hatched outline of a panel whose data does not exist yet. It never carries a figure. */
export function BettyPlannedPanel({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="betty-state-planned betty-planned-panel">
      <p>{title}</p>
      {children ? <div>{children}</div> : null}
    </div>
  );
}

/** Hatched tiles in the figure strip's shape. */
export function BettyPlannedTiles({
  items,
}: {
  items: readonly { key: string; label: string; note: string }[];
}) {
  return (
    <dl className="betty-metrics betty-planned-tiles">
      {items.map((item) => (
        <div key={item.key}>
          <dt>{item.label}</dt>
          <dd aria-hidden="true">···</dd>
          <dd>{item.note}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BettySlider({
  label,
  hint,
  dot,
  min,
  max,
  step = 1,
  value,
  text,
  onChange,
}: {
  label: string;
  hint?: string;
  /** Swatch colour before the label. */
  dot?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  text: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className="betty-slider">
      <label htmlFor={id} data-strong={dot ? true : undefined}>
        {dot ? <span aria-hidden="true" style={{ background: dot }} /> : null}
        {label}
      </label>
      {hint ? <p id={`${id}-hint`}>{hint}</p> : null}
      <div>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={text}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(Number(event.target.value))}
          style={{ "--fill": `${fill}%` } as React.CSSProperties}
        />
        <output htmlFor={id}>{text}</output>
      </div>
    </div>
  );
}

/** One choice out of a few. `chips` draws separate pills in place of the joined track. */
export function BettySegments<Id extends string>({
  label,
  options,
  value,
  onChange,
  chips = false,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id | null;
  onChange: (id: Id) => void;
  chips?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={chips ? "betty-choice-chips" : "betty-segments"}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export type FlowNode = {
  id: string;
  label: string;
  detail: string;
  column: number;
  accent?: boolean;
};
export type FlowEdge = { from: string; to: string };

const FLOW = { width: 176, height: 56, column: 216, row: 76 } as const;

/** Left-to-right flow of labelled nodes. Too wide for a phone, so the caller shows a list there. */
export function BettyFlow({
  label,
  nodes,
  edges,
}: {
  label: string;
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
}) {
  const marker = useId();
  const columns = Math.max(...nodes.map((node) => node.column)) + 1;
  const inColumn = (column: number) => nodes.filter((node) => node.column === column);
  const tallest = Math.max(
    ...Array.from({ length: columns }, (_, column) => inColumn(column).length),
  );
  const width = (columns - 1) * FLOW.column + FLOW.width;
  const height = (tallest - 1) * FLOW.row + FLOW.height;
  const place = new Map(
    Array.from({ length: columns }, (_, column) => inColumn(column)).flatMap((list) =>
      list.map(
        (node, index) =>
          [
            node.id,
            {
              x: node.column * FLOW.column,
              y: ((tallest - list.length) / 2 + index) * FLOW.row,
            },
          ] as const,
      ),
    ),
  );
  return (
    <figure role="img" aria-label={label} className="betty-flow">
      <div style={{ width, height }}>
        <svg aria-hidden="true" width={width} height={height}>
          <defs>
            <marker
              id={marker}
              viewBox="0 0 6 6"
              refX="6"
              refY="3"
              markerWidth="6"
              markerHeight="6"
            >
              <path d="M0 0 6 3 0 6z" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const from = place.get(edge.from)!;
            const to = place.get(edge.to)!;
            const x1 = from.x + FLOW.width;
            const y1 = from.y + FLOW.height / 2;
            const y2 = to.y + FLOW.height / 2;
            const middle = (x1 + to.x) / 2;
            return (
              <path
                key={`${edge.from}-${edge.to}`}
                d={`M${x1} ${y1}H${middle}V${y2}H${to.x}`}
                markerEnd={`url(#${marker})`}
              />
            );
          })}
        </svg>
        {nodes.map((node) => (
          <div
            key={node.id}
            data-accent={node.accent || undefined}
            style={{
              left: place.get(node.id)!.x,
              top: place.get(node.id)!.y,
              width: FLOW.width,
              minHeight: FLOW.height,
            }}
          >
            <strong>{node.label}</strong>
            <span>{node.detail}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
