import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

type PanelProps = {
  testId: string;
  heading: string;
  subtitle?: string;
  source?: string;
  children?: ReactNode;
};

const CELL = "py-2 pr-3 align-top text-sm text-[var(--betty-text)]";
const STRONG = { strong: (chunks: ReactNode) => <strong>{chunks}</strong> };
const CALLOUT =
  "border-l-2 border-[var(--betty-border)] pl-4 text-sm font-semibold text-[var(--betty-text)]";

/** The Panel of betty-account-vision.tsx: the same frame and the same gated note. */
function Panel({ testId, heading, subtitle, source, children }: PanelProps) {
  const t = useTranslations("betty.accountVision");
  return (
    <section
      data-testid={testId}
      className="grid min-w-0 gap-3 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
    >
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{heading}</h2>
      {subtitle ? <p className="text-sm text-[var(--betty-text-muted)]">{subtitle}</p> : null}
      {children}
      <p className="text-[var(--betty-text-muted)]">{t("figures.gated")}</p>
      {source ? <p className="text-xs text-[var(--betty-text-muted)]">{source}</p> : null}
    </section>
  );
}

/** A block with its heading and caption over whatever it holds. */
function Part({
  title,
  caption,
  children,
}: {
  title: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold text-[var(--betty-text)]">{title}</h3>
      {caption ? <p className="text-xs text-[var(--betty-text-muted)]">{caption}</p> : null}
      {children}
    </section>
  );
}

/** A plain table whose header row names the three RP clusters. */
function Matrix({ children }: { children: ReactNode }) {
  const t = useTranslations("betty.accountVisionSingapore.snapshot");
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="text-xs text-[var(--betty-text-muted)]">
            <th scope="col" />
            <th scope="col">{t("table.clusters.hps")}</th>
            <th scope="col">{t("table.clusters.big")}</th>
            <th scope="col">{t("table.clusters.mnc")}</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A row: its label, then one cell per cluster. A cell with no copy stays blank. */
function Row({ label, cells = [] }: { label: string; cells?: ReactNode[] }) {
  return (
    <tr className="border-t border-[var(--betty-border)]">
      <th scope="row" className={`${CELL} font-medium`}>
        {label}
      </th>
      {[0, 1, 2].map((i) => (
        <td key={i} className={CELL}>
          {cells[i]}
        </td>
      ))}
    </tr>
  );
}

/** A recommendation card: name and tagline, plus a bullet where its copy survives gating. */
function Card({ name, tagline, bullet }: { name: string; tagline: string; bullet?: ReactNode }) {
  return (
    <article className="grid content-start gap-2">
      <header className="grid gap-1">
        <h4 className="text-sm font-semibold text-[var(--betty-text)]">{name}</h4>
        <p className="text-xs text-[var(--betty-text-muted)]">{tagline}</p>
      </header>
      {bullet ? <p className={CELL}>{bullet}</p> : null}
    </article>
  );
}

export function BettyAccountVisionSingapore() {
  const t = useTranslations("betty.accountVisionSingapore.snapshot");
  return (
    <Panel testId="betty-account-vision-singapore-snapshot" heading={t("heading")}>
      <Part title={t("table.title")} caption={t("table.caption")}>
        <Matrix>
          <Row label={t("table.rows.accounts")} />
          <Row
            label={t("table.rows.asks")}
            cells={[
              t.rich("table.asks.hps", STRONG),
              t.rich("table.asks.big", STRONG),
              t.rich("table.asks.mnc", STRONG),
            ]}
          />
          <Row
            label={t("table.rows.skills")}
            cells={[t("table.skills.hps"), t("table.skills.big"), t("table.skills.mnc")]}
          />
          <Row label={t("table.rows.gaps")} />
        </Matrix>
      </Part>
      <Part title={t("coverage.heading")} caption={t("coverage.subtitle")}>
        <Matrix>
          <Row label={t("coverage.rows.dc")} />
          <Row label={t("coverage.rows.ie")} />
          <Row label={t("coverage.rows.song")} />
          <Row label={t("coverage.rows.sce")} />
          <Row label={t("coverage.rows.fin")} />
          <Row label={t("coverage.rows.tal")} />
          <Row label={t("coverage.rows.cyber")} />
        </Matrix>
      </Part>
      <Part title={t("recommendation.title")} caption={t("recommendation.caption")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card
            name={t("recommendation.cards.buy.name")}
            tagline={t("recommendation.cards.buy.tagline")}
            bullet={t.rich("recommendation.cards.buy.bullet", STRONG)}
          />
          <Card
            name={t("recommendation.cards.build.name")}
            tagline={t("recommendation.cards.build.tagline")}
          />
          <Card
            name={t("recommendation.cards.borrow.name")}
            tagline={t("recommendation.cards.borrow.tagline")}
            bullet={t.rich("recommendation.cards.borrow.bullet", STRONG)}
          />
          <Card
            name={t("recommendation.cards.rent.name")}
            tagline={t("recommendation.cards.rent.tagline")}
          />
        </div>
      </Part>
      <div className="grid gap-3 border-t border-[var(--betty-border)] pt-4 md:grid-cols-2">
        <h4 className={CALLOUT}>{t("callouts.aspiration")}</h4>
        <h4 className={CALLOUT}>{t("callouts.positioning")}</h4>
      </div>
    </Panel>
  );
}
