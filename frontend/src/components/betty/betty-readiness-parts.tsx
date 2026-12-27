"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { ReadinessRow } from "@/lib/betty/readiness";
import { readinessFigure, readinessHidden } from "@/lib/betty/readiness-view";
import { cn } from "@/lib/utils";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Text for one table cell: the figure, or why there is none. */
export function useReadinessCell() {
  const t = useTranslations("betty.readiness");
  return (row: ReadinessRow, field: string, format: (value: number) => string = counts.format) => {
    const value = readinessFigure(row, field);
    return value === null ? t(readinessHidden(row, field) ? "hidden" : "missing") : format(value);
  };
}

/** A panel with its title, optional description and control; `wide` spans both grid columns. */
export function ReadinessPanel({
  title,
  description,
  action,
  wide = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <article className={cn("betty-panel", wide && "md:col-span-2")}>
      <header>
        <div className="min-w-0 flex-1 basis-56">
          <h2>{title}</h2>
          {description ? (
            <p className="betty-panel-description max-w-[46ch]">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </article>
  );
}

/** A small label over a rule that opens a run of panels. */
export function SectionBand({ label }: { label: string }) {
  return (
    <h2 className="border-b border-[var(--betty-border)] pt-0.5 pb-2 text-xs font-semibold text-[var(--betty-text-muted)]">
      {label}
    </h2>
  );
}

export function ReadinessNote({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-xs text-[var(--betty-text-muted)]">{children}</p>;
}

export type ReadinessTableRow = { key: string; cells: ReactNode[] };

/**
 * A table from md up. Below md each row is a block: its name, then every value under its column
 * name, two to a line, because a wide table would be cut off at the panel edge.
 */
export function ReadinessTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: readonly string[];
  rows: readonly ReadinessTableRow[];
}) {
  return (
    <>
      <div className="hidden min-w-0 overflow-x-auto md:block">
        <table className="betty-table">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col" className="text-left">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, cells: [name, ...values] }) => (
              <tr key={key}>
                <th scope="row" className="text-left">
                  {name}
                </th>
                {values.map((value, index) => (
                  <td key={columns[index + 1]}>{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label={label} className="grid min-w-0 gap-3 md:hidden">
        {rows.map(({ key, cells: [name, ...values] }) => (
          <li
            key={key}
            className="grid min-w-0 gap-2 border-b border-[var(--betty-border)] pb-3 last:border-b-0 last:pb-0"
          >
            <span className="text-[13px] font-semibold">{name}</span>
            <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2">
              {values.map((value, index) => (
                <div key={columns[index + 1]} className="grid min-w-0 content-start gap-0.5">
                  <dt className="text-xs text-[var(--betty-text-muted)]">{columns[index + 1]}</dt>
                  <dd className="min-w-0 text-[13px] tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A compact native select, so the phone keeps its own picker. */
export function ReadinessSelect<Id extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Id;
  options: readonly { id: Id; label: string }[];
  onChange: (id: Id) => void;
}) {
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value as Id)}
        className="h-7 appearance-none rounded-[8px] border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] pr-7 pl-2 text-[13px] font-medium shadow-[var(--betty-shadow-card)] pointer-coarse:h-11"
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        size={14}
        className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
      />
    </span>
  );
}

/** Two or three exclusive views in one track. */
export function BettySegments<Id extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly { id: Id; label: string }[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex rounded-[10px] bg-[var(--betty-page)] p-0.5"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={item.id === value}
          onClick={() => onChange(item.id)}
          className="min-h-7 rounded-[8px] px-2.5 text-sm text-[var(--betty-text-muted)] aria-pressed:bg-[var(--betty-surface)] aria-pressed:font-medium aria-pressed:text-[var(--betty-text)] aria-pressed:shadow-[var(--betty-shadow-card)] pointer-coarse:min-h-11"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
