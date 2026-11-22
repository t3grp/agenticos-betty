import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

type PanelProps = {
  testId: string;
  heading: string;
  children?: ReactNode;
};

const CELL = "py-2 pr-3 align-top text-sm text-[var(--betty-text)]";
const STRONG = { strong: (chunks: ReactNode) => <strong>{chunks}</strong> };
const CALLOUT =
  "border-l-2 border-[var(--betty-border)] pl-4 text-sm font-semibold text-[var(--betty-text)]";
const BLANK: null[] = [null, null, null];

/**
 * Catalog slugs of the skill families, in order. The aspirational ones carry a tag.
 * Unmapped rows have no pod to name, so their pod cell stays empty.
 */
const FAMILIES: { slug: string; aspirational?: boolean; unmapped?: boolean }[] = [
  { slug: "sap", unmapped: true },
  { slug: "software" },
  { slug: "customer", unmapped: true },
  { slug: "solution" },
  { slug: "business" },
  { slug: "data", aspirational: true },
  { slug: "cyber", unmapped: true },
  { slug: "programme", unmapped: true },
  { slug: "testing", unmapped: true },
  { slug: "cloud" },
  { slug: "core" },
  { slug: "human", aspirational: true },
  { slug: "agentic", aspirational: true },
  { slug: "machine", aspirational: true },
];

/** Catalog slugs of the tools, in order. */
const TOOLS = ["palantir", "mlops", "azure", "responsible", "java", "enterprise", "aws"];

/** Catalog slugs of the accounts, in order. The plan ambition of the last one is withheld. */
const ACCOUNTS: { slug: string; ambition: boolean }[] = [
  { slug: "defence", ambition: true },
  { slug: "citizen", ambition: true },
  { slug: "standard", ambition: true },
  { slug: "peers", ambition: false },
];

/** The Panel of betty-account-vision.tsx: the same frame and the same gated note. */
function Panel({ testId, heading, children }: PanelProps) {
  const t = useTranslations("betty.accountVision");
  return (
    <section
      data-testid={testId}
      className="grid min-w-0 gap-3 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
    >
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{heading}</h2>
      {children}
      <p className="text-[var(--betty-text-muted)]">{t("figures.gated")}</p>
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

/** A plain table. Its header row is the heads it is given; a null head stays blank. */
function Matrix({ heads, children }: { heads: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="text-xs text-[var(--betty-text-muted)]">
            {heads.map((head, i) => (
              <th key={i} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A row: its label, then one cell per column. A null cell stays blank. */
function Row({ label, cells }: { label: ReactNode; cells: ReactNode[] }) {
  return (
    <tr className="border-t border-[var(--betty-border)]">
      <th scope="row" className={`${CELL} font-medium`}>
        {label}
      </th>
      {cells.map((cell, i) => (
        <td key={i} className={CELL}>
          {cell}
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

/** The snapshot: the cluster table, the coverage table, the recommendation and the callouts. */
function SnapshotSection() {
  const t = useTranslations("betty.accountVisionSingapore.snapshot");
  const clusterHeads = [
    null,
    t("table.clusters.hps"),
    t("table.clusters.big"),
    t("table.clusters.mnc"),
  ];
  return (
    <Panel testId="betty-account-vision-singapore-snapshot" heading={t("heading")}>
      <Part title={t("table.title")} caption={t("table.caption")}>
        <Matrix heads={clusterHeads}>
          <Row label={t("table.rows.accounts")} cells={BLANK} />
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
          <Row label={t("table.rows.gaps")} cells={BLANK} />
        </Matrix>
      </Part>
      <Part title={t("coverage.heading")}>
        <Matrix heads={clusterHeads}>
          <Row label={t("coverage.rows.dc")} cells={BLANK} />
          <Row label={t("coverage.rows.ie")} cells={BLANK} />
          <Row label={t("coverage.rows.song")} cells={BLANK} />
          <Row label={t("coverage.rows.sce")} cells={BLANK} />
          <Row label={t("coverage.rows.fin")} cells={BLANK} />
          <Row label={t("coverage.rows.tal")} cells={BLANK} />
          <Row label={t("coverage.rows.cyber")} cells={BLANK} />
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

/** The skill families: open demand, with the pod that owns each one. */
function FamiliesTable() {
  const t = useTranslations("betty.accountVisionSingapore.demand.families");
  const heads = [
    t("columns.name"),
    t("columns.share"),
    t("columns.open"),
    t("columns.level"),
    t("columns.critical"),
    t("columns.over90"),
    t("columns.contractor"),
    t("columns.pod"),
  ];
  return (
    <Part title={t("title")} caption={t("caption")}>
      <Matrix heads={heads}>
        {FAMILIES.map(({ slug, aspirational, unmapped }) => (
          <Row
            key={slug}
            label={
              <>
                {t(`rows.${slug}.name`)}
                {aspirational ? (
                  <span className="ml-2 text-xs text-[var(--betty-text-muted)]">
                    {t("aspirational")}
                  </span>
                ) : null}
              </>
            }
            cells={[null, null, null, null, null, null, unmapped ? null : t(`rows.${slug}.pod`)]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** The toolset the framework covers, against the tools open roles ask for. */
function ToolsTable() {
  const t = useTranslations("betty.accountVisionSingapore.demand.tools");
  const heads = [t("columns.name"), t("columns.framework"), t("columns.open")];
  return (
    <Part title={t("title")}>
      <Matrix heads={heads}>
        {TOOLS.map((slug) => (
          <Row
            key={slug}
            label={t(`rows.${slug}.name`)}
            cells={[t(`rows.${slug}.framework`), null]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** The plan ambition and the demand signal, by account, with the read of each. */
function AccountsTable() {
  const t = useTranslations("betty.accountVisionSingapore.demand.accounts");
  const heads = [
    t("columns.account"),
    t("columns.ambition"),
    t("columns.demand"),
    t("columns.read"),
  ];
  return (
    <Part title={t("title")}>
      <Matrix heads={heads}>
        {ACCOUNTS.map(({ slug, ambition }) => (
          <Row
            key={slug}
            label={t(`rows.${slug}.name`)}
            cells={[ambition ? t(`rows.${slug}.ambition`) : null, null, t(`rows.${slug}.read`)]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** The demand panel: families, tools and accounts, then the so-what heading. */
function DemandSection() {
  const t = useTranslations("betty.accountVisionSingapore.demand");
  return (
    <Panel testId="betty-account-vision-singapore-demand" heading={t("title")}>
      <FamiliesTable />
      <ToolsTable />
      <AccountsTable />
      <div className="border-t border-[var(--betty-border)] pt-4">
        <h4 className={CALLOUT}>{t("soWhat.title")}</h4>
      </div>
    </Panel>
  );
}

/** The rivals, in source order. A firm the source leaves as a dash is absent, so its field is left out. */
const RIVALS: {
  account: string;
  tier: string;
  advisory?: string;
  localIt?: string;
  globalIt?: string;
  price?: string;
}[] = [
  { account: "citizen", tier: "diamond", advisory: "deloitte", localIt: "ncs" },
  { account: "power", tier: "portfolio", advisory: "deloitte", localIt: "ncs" },
  {
    account: "transport",
    tier: "foundation",
    advisory: "deloitte",
    localIt: "ncs",
    globalIt: "ibm",
    price: "outsystems",
  },
  { account: "changi", tier: "portfolio", advisory: "deloitte", localIt: "ncs" },
  { account: "temasek", tier: "opportunistic", localIt: "ncs" },
  {
    account: "singtel",
    tier: "foundation",
    advisory: "deloitteMcKinseyBcg",
    globalIt: "ibmThoughtworks",
  },
  { account: "engineering", tier: "portfolio", advisory: "deloitteEy" },
  { account: "dyson", tier: "foundation", advisory: "deloitteEyBain", globalIt: "tcs" },
  { account: "security", tier: "foundation", advisory: "deloitte", globalIt: "tcs" },
  { account: "standard", tier: "foundation", globalIt: "ibmCapgemini" },
  { account: "uob", tier: "diamond", globalIt: "ibm" },
  { account: "ocbc", tier: "opportunistic", advisory: "mckinseyBigFour" },
  { account: "frasers", tier: "portfolio", advisory: "bigFour" },
  { account: "mas", tier: "portfolio", price: "optimum" },
];

/** Where the rivals show up: each account, its class, and the firm that meets us there. */
function RivalsTable() {
  const t = useTranslations("betty.accountVisionSingapore.positioning");
  const heads = [
    t("rivals.columns.account"),
    t("rivals.columns.class"),
    t("rivals.columns.roles"),
    t("rivals.columns.advisory"),
    t("rivals.columns.localIt"),
    t("rivals.columns.globalIt"),
    t("rivals.columns.price"),
  ];
  return (
    <Part title={t("rivals.title")} caption={t("rivals.caption")}>
      <Matrix heads={heads}>
        {RIVALS.map(({ account, tier, advisory, localIt, globalIt, price }) => (
          <Row
            key={account}
            label={t(`rivals.accounts.${account}`)}
            cells={[
              t(`rivals.classes.${tier}`),
              null,
              advisory ? t(`rivals.advisory.${advisory}`) : null,
              localIt ? t(`rivals.localIt.${localIt}`) : null,
              globalIt ? t(`rivals.globalIt.${globalIt}`) : null,
              price ? t(`rivals.price.${price}`) : null,
            ]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** A position card: its group name, then the fields its copy keeps. */
function PositionCard({ group, children }: { group: string; children: ReactNode }) {
  return (
    <article className="grid content-start gap-3">
      <h4 className="text-sm font-semibold text-[var(--betty-text)]">{group}</h4>
      <dl className="grid gap-3">{children}</dl>
    </article>
  );
}

/** One field of a card: its label, then its copy. A withheld field is not rendered at all. */
function PositionField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-xs text-[var(--betty-text-muted)]">{label}</dt>
      <dd className="text-sm text-[var(--betty-text)]">{children}</dd>
    </div>
  );
}

/** The positioning panel: the rivals, the three position cards, then the two callouts. */
function PositioningSection() {
  const t = useTranslations("betty.accountVisionSingapore.positioning");
  return (
    <Panel testId="betty-account-vision-singapore-positioning" heading={t("title")}>
      <RivalsTable />
      <Part title={t("positionTitle")} caption={t("positionCaption")}>
        <div className="grid gap-4 md:grid-cols-3">
          <PositionCard group={t("cards.advisory.group")}>
            <PositionField label={t("cards.fields.where")}>
              {t("cards.advisory.where")}
            </PositionField>
            <PositionField label={t("cards.fields.clients")}>
              {t("cards.advisory.clients")}
            </PositionField>
            <PositionField label={t("cards.fields.position")}>
              <strong>{t("cards.advisory.positionStrong")}</strong>{" "}
              {t("cards.advisory.positionText")}
            </PositionField>
            <PositionField label={t("cards.fields.fix")}>{t("cards.advisory.fix")}</PositionField>
          </PositionCard>
          <PositionCard group={t("cards.local.group")}>
            <PositionField label={t("cards.fields.where")}>{t("cards.local.where")}</PositionField>
            <PositionField label={t("cards.fields.clients")}>
              {t("cards.local.clients")}
            </PositionField>
          </PositionCard>
          <PositionCard group={t("cards.global.group")}>
            <PositionField label={t("cards.fields.where")}>{t("cards.global.where")}</PositionField>
            <PositionField label={t("cards.fields.clients")}>
              {t("cards.global.clients")}
            </PositionField>
            <PositionField label={t("cards.fields.fix")}>{t("cards.global.fix")}</PositionField>
          </PositionCard>
        </div>
      </Part>
      <div className="grid gap-3 border-t border-[var(--betty-border)] pt-4 md:grid-cols-2">
        <h4 className={CALLOUT}>{t("callouts.strongest")}</h4>
        <h4 className={CALLOUT}>{t("callouts.exposed")}</h4>
      </div>
    </Panel>
  );
}

export function BettyAccountVisionSingapore() {
  return (
    <div className="grid min-w-0 gap-6">
      <SnapshotSection />
      <DemandSection />
      <PositioningSection />
    </div>
  );
}
