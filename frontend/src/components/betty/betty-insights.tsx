"use client";

import { EARLY_INSIGHTS, type EarlyInsightsText } from "@/lib/betty/early-insights";

const card =
  "grid content-start gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5";
const chip =
  "rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium text-[var(--betty-accent-500)]";

function Rich({ value }: { value: EarlyInsightsText }) {
  return (
    <>
      {value.lead ? <span className="font-semibold text-[var(--betty-text)]">{value.lead}</span> : null}
      {value.text}
    </>
  );
}

/** Jun's Singapore Early Insights: ten findings worth testing, none settled yet. */
export function BettyInsights() {
  const content = EARLY_INSIGHTS;
  const { findings, open, usage } = content;
  return (
    <section aria-labelledby="betty-insights-title" className="grid min-w-0 gap-4">
      <header className="grid min-w-0 gap-3">
        <p className="text-xs font-semibold tracking-wide text-[var(--betty-accent-500)] uppercase">
          {content.eyebrow}
        </p>
        <h1
          id="betty-insights-title"
          className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]"
        >
          {content.title}{" "}
          <span className="text-[var(--betty-accent-500)]">{content.titleAccent}</span>
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {content.lede.map((part) => (
            <Rich key={part.text} value={part} />
          ))}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--betty-text-muted)]">
          {content.meta.map((item, index) => (
            <li key={item} className={index === 0 ? "font-semibold text-[var(--betty-text)]" : undefined}>
              {item}
            </li>
          ))}
        </ul>
      </header>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {content.stats.map((stat) => (
          <div key={stat.value} className={`${card} justify-end`}>
            <p className="text-2xl font-semibold text-[var(--betty-text)] tabular-nums">
              {stat.value}
            </p>
            <p className="text-xs text-[var(--betty-text-muted)]">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* i18n-exempt: source nav label from early-insights-panels.tsx; catalog key listed in betty-docs/port-notes-a.md. */}
      <nav aria-label="Findings" className="flex flex-wrap gap-2">
        {findings.rows.map((row) => (
          <a
            key={row.id}
            href={`#${row.id}`}
            className="rounded-full border border-[var(--betty-border)] px-3 py-1 text-xs font-medium text-[var(--betty-accent-500)]"
          >
            {row.number} {row.short}
          </a>
        ))}
      </nav>
      <p className="text-sm text-[var(--betty-text-muted)]">{content.note}</p>

      <article className={card} aria-labelledby="betty-insights-findings">
        <header className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-[var(--betty-accent-500)]">
            {findings.number}
          </span>
          <h2
            id="betty-insights-findings"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {findings.title}
          </h2>
          <span className={chip}>{findings.chip}</span>
        </header>
        <blockquote className="max-w-4xl border-l-4 border-[var(--betty-accent-500)] pl-4 text-base font-medium italic text-[var(--betty-text)]">
          {findings.verdict}
        </blockquote>
        <ol className="grid divide-y divide-[var(--betty-border)]">
          {findings.rows.map((row) => (
            <li key={row.id} id={row.id} className="flex scroll-mt-24 gap-4 py-4">
              <span className="w-8 shrink-0 pt-1 text-xs font-semibold text-[var(--betty-accent-500)]">
                {row.number}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-start md:gap-6">
                <p className="flex-1 text-sm leading-relaxed text-[var(--betty-text-muted)]">
                  <span className="font-semibold text-[var(--betty-text)]">{row.lead}</span>{" "}
                  {row.text}
                  {row.asOf ? <span className="text-xs"> {row.asOf}</span> : null}
                </p>
                <span className="w-fit shrink-0 rounded-xl bg-[var(--betty-accent-100)] px-3 py-1 text-center text-xs font-semibold text-[var(--betty-accent-500)] md:w-40">
                  {row.metric.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </span>
              </div>
            </li>
          ))}
        </ol>
      </article>

      <article className={card} aria-labelledby="betty-insights-open">
        <header className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-[var(--betty-accent-500)]">
            {open.number}
          </span>
          <h2
            id="betty-insights-open"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {open.title}
          </h2>
          <span className={chip}>{open.chip}</span>
        </header>
        <p className="text-sm text-[var(--betty-text-muted)]">{open.subtitle}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {open.cards.map((item) => (
            <div
              key={item.title}
              className="grid content-start gap-2 rounded-xl border border-[var(--betty-border)] p-4"
            >
              <p className="text-xs font-semibold text-[var(--betty-accent-500)]">{item.label}</p>
              <h3 className="text-sm font-semibold text-[var(--betty-text)]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">{item.text}</p>
            </div>
          ))}
        </div>
      </article>

      <article className={card} aria-labelledby="betty-insights-usage">
        <h2
          id="betty-insights-usage"
          className="text-base font-semibold text-[var(--betty-text)]"
        >
          {usage.label}
        </h2>
        <div className="grid gap-4 lg:grid-cols-2 lg:items-center">
          <p className="text-base font-medium italic text-[var(--betty-text)]">{usage.quote}</p>
          <ul className="grid list-disc gap-2 pl-4">
            {usage.points.map((point) => (
              <li key={point} className="text-sm leading-relaxed text-[var(--betty-text)]">
                {point}
              </li>
            ))}
          </ul>
        </div>
      </article>

      <div className="flex flex-wrap justify-between gap-2">
        {content.footer.map((line) => (
          <p key={line} className="text-xs text-[var(--betty-text-faint)]">
            {line}
          </p>
        ))}
      </div>
    </section>
  );
}
