"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/** What a panel shows instead of figures. `planned` is the hatched box, `error` can offer a retry. */
export function BettyState({
  kind,
  title,
  children,
  onRetry,
}: {
  kind: "empty" | "planned" | "error";
  title: string;
  children?: ReactNode;
  onRetry?: () => void;
}) {
  const t = useTranslations("betty.state");
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`grid min-h-36 place-content-center justify-items-center gap-3 p-5 text-center ${kind === "planned" ? "betty-state-planned" : ""}`}
    >
      <p className="text-base font-semibold">{title}</p>
      {children ? (
        <div className="max-w-md text-sm text-[var(--betty-text-muted)]">{children}</div>
      ) : null}
      {onRetry ? (
        <button type="button" className="betty-header-control mt-2" onClick={onRetry}>
          {t("retry")}
        </button>
      ) : null}
    </div>
  );
}

/** A page's shape while its first read is pending, so the layout does not jump when data lands. */
export function BettyPageSkeleton({
  label,
  panels = 4,
  header = true,
}: {
  label: string;
  panels?: number;
  /** False where the page already shows its heading above. */
  header?: boolean;
}) {
  return (
    <div role="status" aria-label={label} className="grid gap-4">
      <span className="sr-only">{label}</span>
      {header ? (
        <div aria-hidden="true" className="grid gap-3">
          <div className="betty-skeleton h-8 w-2/3 max-w-xl" />
          <div className="betty-skeleton h-5 w-1/2 max-w-md" />
          <div className="betty-skeleton mt-2 h-9 w-full" />
        </div>
      ) : null}
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: panels }, (_, index) => (
          <div key={index} className="betty-panel">
            <div className="betty-skeleton mb-7 h-5 w-1/3" />
            <div className="betty-skeleton h-64 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
