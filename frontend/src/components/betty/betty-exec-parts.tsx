"use client";

import type { ComponentProps, ReactNode } from "react";

import { BettyMetrics } from "./betty-charts";
import "./betty-exec.css";

/** The full row of a two-column page grid. */
export const WIDE = "md:col-span-2";

export type Kpi = { label: string; value: string; detail?: ReactNode; status?: ReactNode };
const isFigure = (value: string) => /^[<\d]/.test(value);

/** Betty-next's PreBoardUiHero: decision headline, copy, figures, then the module tabs. */
export function BettyHero({
  id,
  title,
  copy,
  aside,
  stats = [],
  tabs,
  oneLine = false,
}: {
  id: string;
  title: string;
  copy: ReactNode;
  aside?: ReactNode;
  stats?: readonly Kpi[];
  tabs?: ReactNode;
  oneLine?: boolean;
}) {
  return (
    <section className="grid min-w-0 gap-4" aria-labelledby={id}>
      <header
        className={`flex min-w-0 flex-wrap items-end justify-between gap-4 ${oneLine ? "xl:flex-nowrap" : ""}`}
      >
        <div className={`max-w-3xl min-w-0 ${oneLine ? "xl:max-w-none xl:flex-1" : ""}`}>
          <h1 id={id} className={`text-2xl font-semibold ${oneLine ? "xl:truncate" : ""}`}>
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--betty-text-muted)]">{copy}</p>
        </div>
        {aside}
      </header>
      {stats.length && stats.every((item) => isFigure(item.value)) ? (
        <BettyMetrics
          items={stats.map(({ label, value, detail }) => ({ key: label, label, value, detail }))}
        />
      ) : stats.length ? (
        <KpiCards cards={stats} stack />
      ) : null}
      {tabs ? <div className="min-w-0">{tabs}</div> : null}
    </section>
  );
}

/** The room a hero takes while its figures load, so the tabs under it stay put. */
export function BettyHeroSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-2">
      <div className="betty-skeleton h-8 w-2/3 max-w-xl" />
      <div className="betty-skeleton h-5 w-1/2 max-w-md" />
    </div>
  );
}

const XL_COLUMNS = ["", "", "xl:grid-cols-2", "xl:grid-cols-3", "xl:grid-cols-4"];

/** Separate figure cards: two-up on a phone (one-up with `stack`), one row from xl, no empty cell. */
export function KpiCards({ cards, stack = false }: { cards: readonly Kpi[]; stack?: boolean }) {
  const odd = cards.length % 2 === 1;
  return (
    <dl
      className={`grid min-w-0 gap-3 ${stack ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2"} ${XL_COLUMNS[cards.length] ?? ""}`}
    >
      {cards.map((card, index) => (
        <div
          key={card.label}
          className={`betty-panel flex flex-col gap-1 break-words ${odd && index === cards.length - 1 ? (stack ? "sm:col-span-2 xl:col-span-1" : "col-span-2 xl:col-span-1") : ""}`}
        >
          <dt className="flex min-h-6 flex-wrap items-start justify-between gap-3 text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
            {card.label}
            {card.status}
          </dt>
          <dd
            className={`font-semibold ${!isFigure(card.value) && card.value.length > 12 ? "text-base" : "text-2xl tabular-nums"}`}
          >
            {card.value}
          </dd>
          {card.detail ? (
            <dd className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
              {card.detail}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

export function Panel({
  title,
  description,
  action,
  className = "",
  category,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  category?: BettyCategory;
  children: ReactNode;
}) {
  return (
    <article className={`betty-panel ${className}`} data-category={category}>
      <header>
        <div className="min-w-0 flex-[1_1_12rem]">
          <h2>{title}</h2>
          {description ? <p className="betty-panel-description">{description}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </article>
  );
}

export type BettyCategory = "brand" | "cost" | "attrition" | "skills";

/** Figures inside a panel: the strip loses its own frame and lines up with the panel's text. */
export function PanelMetrics({ items }: { items: ComponentProps<typeof BettyMetrics>["items"] }) {
  return (
    <div className="betty-panel-metrics">
      <BettyMetrics items={items} />
    </div>
  );
}

/** A quiet section name with a hairline under it. */
export function SectionBand({ label, prefix }: { label: string; prefix?: string }) {
  return (
    <div className="border-b border-[var(--betty-border)] pt-0.5 pb-2">
      <h2 className="text-xs font-semibold text-[var(--betty-text-muted)]">
        {prefix ? <span className="sr-only">{prefix}</span> : null}
        {label}
      </h2>
    </div>
  );
}

/** One row for a measure with no source in this scope. */
export function CompactState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-4 py-2 text-[13px] leading-[18px] shadow-[var(--betty-shadow-card)]"
    >
      <span className="font-semibold">{title}</span>
      <span className="min-w-0 text-[var(--betty-text-muted)]">{children}</span>
    </div>
  );
}

/** Betty-next's segmented control: one grey track that scrolls sideways on a phone. */
export function Segmented<Id extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  return (
    <div className="max-w-full min-w-0 overflow-x-auto">
      <div
        role="group"
        aria-label={label}
        className="inline-flex rounded-xl bg-[var(--betty-page)] p-1"
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === value}
            onClick={() => onChange(option.id)}
            className="rounded-lg px-2.5 py-1 text-sm whitespace-nowrap text-[var(--betty-text-muted)] aria-pressed:bg-[var(--betty-surface)] aria-pressed:font-medium aria-pressed:text-[var(--betty-text)] aria-pressed:shadow-sm pointer-coarse:min-h-11"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
