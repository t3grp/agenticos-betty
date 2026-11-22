import type { ReactNode } from "react";

import styles from "./betty-architecture.module.css";

type PanelProps = { className?: string; children: ReactNode };

export function Panel({ className = "", children }: PanelProps) {
  return (
    <div
      className={`grid min-w-0 gap-3 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4 ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHead({ title, pill }: { title: string; pill?: string }) {
  return (
    <div className={styles.sectionHead}>
      <h2>{title}</h2>
      {pill ? <span className={styles.hintPill}>{pill}</span> : null}
    </div>
  );
}

type CardProps = { kicker?: string; title: string; description: string };

export function Card({ kicker, title, description }: CardProps) {
  return (
    <Panel className="h-full">
      {kicker ? <span className={styles.kicker}>{kicker}</span> : null}
      <h3 className="m-0 text-base font-semibold text-[var(--betty-text)]">{title}</h3>
      <p className="m-0 text-sm text-[var(--betty-text-muted)]">{description}</p>
    </Panel>
  );
}
