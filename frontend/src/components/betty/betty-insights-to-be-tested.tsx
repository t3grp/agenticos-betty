import { useTranslations } from "next-intl";

import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";

const EYEBROW = "text-xs font-semibold uppercase tracking-wide text-[var(--betty-text-muted)]";
const MUTED = "text-sm text-[var(--betty-text-muted)]";
const BODY = "text-sm text-[var(--betty-text)]";
const PANEL =
  "grid min-w-0 content-start gap-4 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4";

function SectionHead({ number, title, chip }: { number: string; title: string; chip: string }) {
  return (
    <header className="flex flex-wrap items-center gap-3">
      <span className={EYEBROW}>{number}</span>
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{title}</h2>
      <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs text-[var(--betty-text-muted)]">
        {chip}
      </span>
    </header>
  );
}

const ROWS_KEY = "betty.insightsToBeTested.findings.rows";
const CARDS_KEY = "betty.insightsToBeTested.open.cards";

function FindingRows({ heldCopy }: { heldCopy: HeldCopy | null }) {
  const t = useTranslations("betty.insightsToBeTested.findings.rows");
  const rows = [
    { number: "01", short: t("f1.short"), lead: t("f1.lead"), text: t("f1.text") },
    { number: "02", short: t("f2.short"), lead: t("f2.lead"), text: t("f2.text") },
    { number: "03", short: t("f3.short"), lead: t("f3.lead"), text: t("f3.text") },
    {
      number: "04",
      short: t("f4.short"),
      lead: t("f4.lead"),
      text: heldCopy?.[`${ROWS_KEY}.f4.text`] ?? t("f4.text"),
    },
    { number: "05", short: t("f5.short"), lead: t("f5.lead"), text: t("f5.text") },
    { number: "06", short: t("f6.short"), lead: t("f6.lead"), text: t("f6.text") },
    {
      number: "07",
      short: t("f7.short"),
      lead: t("f7.lead"),
      text: heldCopy?.[`${ROWS_KEY}.f7.text`] ?? t("f7.text"),
    },
    { number: "08", short: t("f8.short"), lead: t("f8.lead"), text: t("f8.text") },
    { number: "09", short: t("f9.short"), lead: t("f9.lead"), text: t("f9.text") },
    { number: "10", short: t("f10.short"), lead: t("f10.lead"), text: t("f10.text") },
  ];
  return (
    <ol className="grid divide-y divide-[var(--betty-border)]">
      {rows.map((row) => (
        <li key={row.number} className="grid gap-1 py-3">
          <p className="flex flex-wrap items-baseline gap-3 text-sm font-semibold text-[var(--betty-text)]">
            <span className="text-xs text-[var(--betty-text-muted)]">{row.number}</span>
            <span>{row.short}</span>
          </p>
          <p className={BODY}>
            <span className="font-semibold">{row.lead}</span> {row.text}
          </p>
        </li>
      ))}
    </ol>
  );
}

function OpenCards({ heldCopy }: { heldCopy: HeldCopy | null }) {
  const t = useTranslations("betty.insightsToBeTested.open.cards");
  const cards = [
    { id: "c1", label: t("c1.label"), title: t("c1.title"), text: t("c1.text") },
    {
      id: "c2",
      label: t("c2.label"),
      title: heldCopy?.[`${CARDS_KEY}.c2.title`] ?? t("c2.title"),
      text: t("c2.text"),
    },
    { id: "c3", label: t("c3.label"), title: t("c3.title"), text: t("c3.text") },
    { id: "c4", label: t("c4.label"), title: t("c4.title"), text: t("c4.text") },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {cards.map((card) => (
        <div
          key={card.id}
          className="grid content-start gap-2 rounded-md border border-[var(--betty-border)] p-3"
        >
          <p className={EYEBROW}>{card.label}</p>
          <h3 className="font-semibold text-[var(--betty-text)]">{card.title}</h3>
          <p className={MUTED}>{card.text}</p>
        </div>
      ))}
    </div>
  );
}

export function BettyInsightsToBeTested({ heldCopy }: { heldCopy: HeldCopy | null }) {
  const t = useTranslations("betty.insightsToBeTested");
  return (
    <article className="grid min-w-0 gap-4">
      <header className="grid min-w-0 gap-3">
        <p className={EYEBROW}>{t("eyebrow")}</p>
        <h1
          data-tour="betty-insights-to-be-tested"
          className="text-2xl font-semibold text-[var(--betty-text)]"
        >
          {t("title")} <span className="text-[var(--betty-text-muted)]">{t("titleAccent")}</span>
        </h1>
        <p className="max-w-3xl text-sm text-[var(--betty-text-muted)]">
          {t.rich("lede", {
            strong: (chunks) => (
              <strong className="font-semibold text-[var(--betty-text)]">{chunks}</strong>
            ),
          })}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--betty-text-muted)]">
          <li className="font-semibold text-[var(--betty-text)]">{t("meta.place")}</li>
          <li>{t("meta.cycle")}</li>
          <li>{t("meta.refresh")}</li>
          <li>{t("meta.audience")}</li>
        </ul>
        <p className={MUTED}>{t("figures.gated")}</p>
        <p className={MUTED}>{t("note")}</p>
      </header>

      <section className={PANEL}>
        <SectionHead
          number={t("findings.number")}
          title={t("findings.title")}
          chip={t("findings.chip")}
        />
        <blockquote className="border-l-4 border-[var(--betty-border)] pl-4 text-[var(--betty-text)] italic">
          {t("findings.verdict")}
        </blockquote>
        <FindingRows heldCopy={heldCopy} />
      </section>

      <section className={PANEL}>
        <SectionHead number={t("open.number")} title={t("open.title")} chip={t("open.chip")} />
        <p className={MUTED}>{t("open.subtitle")}</p>
        <OpenCards heldCopy={heldCopy} />
      </section>

      <section className={PANEL}>
        <h2 className="text-base font-semibold text-[var(--betty-text)]">{t("usage.label")}</h2>
        <p className="text-[var(--betty-text)] italic">{t("usage.quote")}</p>
        <ul className="grid list-disc gap-2 pl-5 text-sm text-[var(--betty-text)]">
          <li>{t("usage.points.own")}</li>
          <li>{t("usage.points.noRecommendation")}</li>
          <li>{t("usage.points.headline")}</li>
        </ul>
      </section>

      <footer className="flex flex-wrap justify-between gap-2 text-xs text-[var(--betty-text-muted)]">
        <p>{t("footer.line1")}</p>
        <p>{t("footer.line2")}</p>
      </footer>
    </article>
  );
}
