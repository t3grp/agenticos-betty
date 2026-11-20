"use client";

import { useTranslations } from "next-intl";

import {
  ABOUT_CHALLENGES,
  ABOUT_HERO,
  ABOUT_JOINED_VIEWS,
  ABOUT_PROBLEM,
  ABOUT_SECTIONS,
  HOW_BETTY_WORKS_LINKS,
  NARRATIVE_NOTE,
  NARRATIVE_STEPS,
} from "@/lib/betty/architecture";

const card =
  "grid content-start gap-2 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5";
const pill =
  "rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]";

/** About Betty: the orchestration architecture, as static editorial ported from betty-next. */
export function BettyArchitecture() {
  const t = useTranslations("betty.modules.architecture");
  return (
    <section aria-labelledby="betty-architecture-title" className="grid gap-6">
      <header className="grid gap-2">
        <p className="text-xs font-semibold tracking-wide text-[var(--betty-accent-500)] uppercase">
          {t("title")}
        </p>
        <h1
          id="betty-architecture-title"
          className="text-2xl font-semibold tracking-tight text-[var(--betty-text)]"
        >
          {ABOUT_HERO.titleLead}
          <span className="text-[var(--betty-accent-500)]">{ABOUT_HERO.titleAccent}</span>
        </h1>
        <p className="text-sm font-medium text-[var(--betty-text)]">{ABOUT_HERO.crystalNote}</p>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {ABOUT_HERO.ledeStart}
          <strong className="text-[var(--betty-accent-500)]">{ABOUT_HERO.ledeStrong}</strong>
          {ABOUT_HERO.ledeEnd}
        </p>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {ABOUT_HERO.sectionSub}
        </p>
        <p className="flex flex-wrap gap-2">
          <a
            href={HOW_BETTY_WORKS_LINKS.tour}
            className="rounded-lg bg-[var(--betty-accent-500)] px-3 py-1.5 text-sm font-medium text-white"
          >
            {/* i18n-exempt: source button label; catalog key listed in betty-docs/port-notes-a.md. */}
            Take the guided tour
          </a>
          <a
            href={HOW_BETTY_WORKS_LINKS.model}
            className="rounded-lg border border-[var(--betty-border)] px-3 py-1.5 text-sm font-medium text-[var(--betty-text)]"
          >
            {/* i18n-exempt: source button label; catalog key listed in betty-docs/port-notes-a.md. */}
            Explore the 3D model
          </a>
        </p>
      </header>

      <section aria-labelledby="betty-architecture-challenges" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="betty-architecture-challenges"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {ABOUT_SECTIONS.challenges.title}
          </h2>
          <span className={pill}>{ABOUT_SECTIONS.challenges.pill}</span>
        </div>
        <p className="text-sm text-[var(--betty-text-muted)]">{ABOUT_SECTIONS.challenges.sub}</p>
        <ol className="grid gap-3 md:grid-cols-3">
          {ABOUT_CHALLENGES.map((item) => (
            <li key={item.n} className={card}>
              <p className="text-xs font-semibold text-[var(--betty-accent-500)]">{item.n}</p>
              <h3 className="text-sm font-semibold text-[var(--betty-text)]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
                {item.description}
              </p>
            </li>
          ))}
        </ol>
        <p className="text-sm font-medium text-[var(--betty-text)]">
          {ABOUT_SECTIONS.challenges.note}
        </p>
      </section>

      <section aria-labelledby="betty-architecture-joined" className="grid gap-3">
        <h2
          id="betty-architecture-joined"
          className="text-base font-semibold text-[var(--betty-text)]"
        >
          {ABOUT_SECTIONS.joined.title}
        </h2>
        <p className="text-sm text-[var(--betty-text-muted)]">{ABOUT_SECTIONS.joined.sub}</p>
        <div className="grid gap-3 md:grid-cols-3">
          {ABOUT_JOINED_VIEWS.map((item, index) => (
            <article key={item.label} className={card}>
              <p className="text-xs font-semibold text-[var(--betty-accent-500)]">
                {/* i18n-exempt: source kicker labels from about-betty-architecture.tsx. */}
                {index === 0 ? "Outside" : index === 1 ? "+ Inside" : "= Betty"}
              </p>
              <h3 className="text-sm font-semibold text-[var(--betty-text)]">{item.label}</h3>
              <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">{item.value}</p>
            </article>
          ))}
        </div>
        <p className="text-sm font-medium text-[var(--betty-text)]">{ABOUT_SECTIONS.joined.note}</p>
      </section>

      <section aria-labelledby="betty-architecture-problem" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="betty-architecture-problem"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {ABOUT_SECTIONS.problem.title}
          </h2>
          <span className={pill}>{ABOUT_SECTIONS.problem.pill}</span>
        </div>
        <p className="text-sm text-[var(--betty-text-muted)]">{ABOUT_SECTIONS.problem.sub}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {ABOUT_PROBLEM.map((item) => (
            <article key={item.title} className={card}>
              <h3 className="text-sm font-semibold text-[var(--betty-text)]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
                {item.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="betty-architecture-built" id="built" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="betty-architecture-built"
            className="text-base font-semibold text-[var(--betty-text)]"
          >
            {ABOUT_SECTIONS.built.title}
          </h2>
          <span className={pill}>{ABOUT_SECTIONS.built.pill}</span>
        </div>
        <p className="text-sm text-[var(--betty-text-muted)]">{ABOUT_SECTIONS.built.sub}</p>
        <div className="overflow-x-auto rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[var(--betty-text-muted)]">
                {/* i18n-exempt: source table heading; catalog key listed in betty-docs/port-notes-a.md. */}
                <th scope="col" className="px-4 py-3 font-normal">
                  Step
                </th>
                {/* i18n-exempt: source table heading; catalog key listed in betty-docs/port-notes-a.md. */}
                <th scope="col" className="px-4 py-3 font-normal">
                  Question it answers
                </th>
                {/* i18n-exempt: source table heading; catalog key listed in betty-docs/port-notes-a.md. */}
                <th scope="col" className="px-4 py-3 font-normal">
                  Component
                </th>
                {/* i18n-exempt: source table heading; catalog key listed in betty-docs/port-notes-a.md. */}
                <th scope="col" className="px-4 py-3 font-normal">
                  What it does
                </th>
              </tr>
            </thead>
            <tbody>
              {NARRATIVE_STEPS.map((step) => (
                <tr key={step.n} className="border-t border-[var(--betty-border)] align-top">
                  <td className="px-4 py-3 tabular-nums">{step.n}</td>
                  <td className="px-4 py-3">{step.beat}</td>
                  <td className="px-4 py-3 font-medium">{step.title}</td>
                  <td className="px-4 py-3 text-[var(--betty-text-muted)]">{step.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm font-medium text-[var(--betty-text)]">{NARRATIVE_NOTE}</p>
      </section>

      <footer>
        <p className="text-sm text-[var(--betty-text-muted)]">{ABOUT_SECTIONS.footer}</p>
      </footer>
    </section>
  );
}
