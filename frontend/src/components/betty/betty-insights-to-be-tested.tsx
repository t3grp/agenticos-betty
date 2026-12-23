import { useTranslations } from "next-intl";

import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";

const PURPLE = "text-[var(--betty-accent-700)] dark:text-[var(--betty-accent-300)]";
const EYEBROW =
  "text-xs font-semibold text-[var(--betty-accent-700)] dark:text-[var(--betty-accent-300)]";
const QUOTE =
  "text-[18px] leading-[26px] font-medium text-[var(--betty-accent-700)] dark:text-[var(--betty-accent-300)] italic 2xl:text-[20px]";
const SMALL = "text-[13px] leading-[18px]";
const MUTED = "text-[13px] leading-[18px] text-[var(--betty-text-muted)]";

function SectionHead({
  number,
  title,
  chip,
  tone,
}: {
  number: string;
  title: string;
  chip: string;
  tone: "brand" | "info";
}) {
  return (
    <span className="flex flex-wrap items-center gap-3">
      <span className={EYEBROW}>{number}</span>
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{title}</h2>
      <span className="betty-chip" data-tone={tone}>
        {chip}
      </span>
    </span>
  );
}

const ROWS_KEY = "betty.insightsToBeTested.findings.rows";
const CARDS_KEY = "betty.insightsToBeTested.open.cards";

type Finding = { number: string; short: string; lead: string; text: string };

function useFindings(heldCopy: HeldCopy | null): Finding[] {
  const t = useTranslations("betty.insightsToBeTested.findings.rows");
  return [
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
}

const findingId = (row: Finding) => `finding-${row.number}`;

function FindingLinks({ rows, label }: { rows: Finding[]; label: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-2 gap-y-3">
      {rows.map((row) => (
        <a
          key={row.number}
          href={`#${findingId(row)}`}
          className={`inline-flex items-center rounded-full border border-[var(--betty-accent-300)] px-3 py-1 text-xs font-semibold hover:bg-[var(--betty-accent-100)] dark:hover:bg-[var(--betty-accent-900)] pointer-coarse:min-h-11 ${PURPLE}`}
        >
          {row.number} {row.short}
        </a>
      ))}
    </nav>
  );
}

function FindingRows({ rows }: { rows: Finding[] }) {
  return (
    <ol className="grid divide-y divide-[var(--betty-border)]">
      {rows.map((row) => (
        <li
          key={row.number}
          id={findingId(row)}
          className="flex scroll-mt-24 gap-4 py-4 target:bg-[var(--betty-accent-100)] dark:target:bg-[var(--betty-accent-900)]"
        >
          <span className={`w-8 shrink-0 pt-1 ${EYEBROW}`}>{row.number}</span>
          <p className="min-w-0 flex-1 text-sm text-[var(--betty-text)] 2xl:text-base">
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
          className="grid min-w-0 content-start gap-2 rounded-[16px] bg-[var(--betty-page)] p-4"
        >
          <p className={EYEBROW}>{card.label}</p>
          <h3 className="text-base font-semibold text-[var(--betty-text)]">{card.title}</h3>
          <p className={MUTED}>{card.text}</p>
        </div>
      ))}
    </div>
  );
}

export function BettyInsightsToBeTested({ heldCopy }: { heldCopy: HeldCopy | null }) {
  const t = useTranslations("betty.insightsToBeTested");
  const rows = useFindings(heldCopy);
  return (
    <article className="grid min-w-0 gap-4">
      <header className="grid min-w-0 gap-3">
        <p className={EYEBROW}>{t("eyebrow")}</p>
        <h1
          data-tour="betty-insights-to-be-tested"
          className="text-2xl font-semibold text-[var(--betty-text)]"
        >
          {t("title")} <span className={PURPLE}>{t("titleAccent")}</span>
        </h1>
        <p className="max-w-3xl text-sm text-[var(--betty-text-muted)] 2xl:text-base">
          {t.rich("lede", {
            strong: (chunks) => (
              <strong className="font-semibold text-[var(--betty-text)]">{chunks}</strong>
            ),
          })}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
          <li className="font-semibold text-[var(--betty-text)]">{t("meta.place")}</li>
          <li>{t("meta.cycle")}</li>
          <li>{t("meta.refresh")}</li>
          <li>{t("meta.audience")}</li>
        </ul>
        <p className={MUTED}>{t("figures.gated")}</p>
      </header>
      <FindingLinks rows={rows} label={t("findings.jump")} />
      <p className={`font-medium ${MUTED}`}>{t("note")}</p>

      <section className="betty-panel">
        <header>
          <SectionHead
            number={t("findings.number")}
            title={t("findings.title")}
            chip={t("findings.chip")}
            tone="brand"
          />
        </header>
        <blockquote
          className={`mb-4 max-w-4xl border-l-4 border-[var(--betty-accent-700)] pl-4 dark:border-[var(--betty-accent-300)] ${QUOTE}`}
        >
          {t("findings.verdict")}
        </blockquote>
        <FindingRows rows={rows} />
      </section>

      <section className="betty-panel">
        <header>
          <div>
            <SectionHead
              number={t("open.number")}
              title={t("open.title")}
              chip={t("open.chip")}
              tone="info"
            />
            <p className="betty-panel-description">{t("open.subtitle")}</p>
          </div>
        </header>
        <OpenCards heldCopy={heldCopy} />
      </section>

      <section className="betty-panel">
        <h2>{t("usage.label")}</h2>
        <div className="grid gap-4 lg:grid-cols-2 lg:items-center">
          <p className={QUOTE}>{t("usage.quote")}</p>
          <ul className={`grid list-disc gap-2 pl-4 text-[var(--betty-text)] 2xl:text-sm ${SMALL}`}>
            <li>{t("usage.points.own")}</li>
            <li>{t("usage.points.noRecommendation")}</li>
            <li>{t("usage.points.headline")}</li>
          </ul>
        </div>
      </section>

      <footer className="flex flex-wrap justify-between gap-2 text-xs text-[var(--betty-text-muted)]">
        <p>{t("footer.line1")}</p>
        <p>{t("footer.line2")}</p>
      </footer>
    </article>
  );
}
