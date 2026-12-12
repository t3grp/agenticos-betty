/**
 * ROW-LEVEL (COO #101 hold). Named accounts, rival firms and relationship commentary
 * come only from `view.rows`, which the server fills when BETTY_ACCOUNT_VISION_ROWS is
 * "true" (lib/betty/account-vision-rows.ts). With the flag off, `view` is the grouped
 * aggregate, and no name or commentary is rendered.
 */
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { SingaporeDemand } from "@/lib/betty/account-vision-singapore-demand";
import { formatCount } from "@/lib/betty/native-aggregate";
import type {
  Lead,
  SingaporeCounts,
  SingaporeRows,
  SingaporeView,
  Tally,
  TallyCell,
} from "@/lib/betty/account-vision-rows";

type PanelProps = {
  testId: string;
  heading: string;
  children?: ReactNode;
};

const CELL = "py-2 pr-3 align-top text-sm text-[var(--betty-text)]";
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

/** A lead phrase in bold, then the rest of the sentence as written. */
function Rich({ value }: { value: Lead }) {
  return (
    <>
      <strong>{value.lead}</strong>
      {value.rest}
    </>
  );
}

/**
 * The five count cells of a grouped row, in the order of the rivals' columns. A total that is
 * withheld, because one of its parts is masked, reads as the withheld label.
 */
function tallyCells(tally: Tally, withheld: string): ReactNode[] {
  const cell = (value: TallyCell) => (value === null ? withheld : value);
  return [tally.accounts, tally.advisory, tally.localIt, tally.globalIt, tally.price].map(cell);
}

function rowsOf(view: SingaporeView): SingaporeRows | null {
  return view.mode === "rows" ? view.rows : null;
}

/** The snapshot: the cluster table, the coverage table, the recommendation and the callouts. */
function SnapshotSection({ rows }: { rows: SingaporeRows | null }) {
  const t = useTranslations("betty.accountVisionSingapore.snapshot");
  const clusterHeads = [
    null,
    t("table.clusters.hps"),
    t("table.clusters.big"),
    t("table.clusters.mnc"),
  ];
  const asks = rows
    ? [
        <Rich key="hps" value={rows.snapshot.asks.hps} />,
        <Rich key="big" value={rows.snapshot.asks.big} />,
        <Rich key="mnc" value={rows.snapshot.asks.mnc} />,
      ]
    : BLANK;
  const skills = rows
    ? [rows.snapshot.skills.hps, rows.snapshot.skills.big, rows.snapshot.skills.mnc]
    : BLANK;
  return (
    <Panel testId="betty-account-vision-singapore-snapshot" heading={t("heading")}>
      <Part title={t("table.title")} caption={t("table.caption")}>
        <Matrix heads={clusterHeads}>
          <Row label={t("table.rows.accounts")} cells={BLANK} />
          <Row label={t("table.rows.asks")} cells={asks} />
          <Row label={t("table.rows.skills")} cells={skills} />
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
            bullet={rows ? <Rich value={rows.snapshot.bullets.buy} /> : undefined}
          />
          <Card
            name={t("recommendation.cards.build.name")}
            tagline={t("recommendation.cards.build.tagline")}
          />
          <Card
            name={t("recommendation.cards.borrow.name")}
            tagline={t("recommendation.cards.borrow.tagline")}
            bullet={rows ? <Rich value={rows.snapshot.bullets.borrow} /> : undefined}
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
function FamiliesTable({ demand }: { demand?: SingaporeDemand | null }) {
  const t = useTranslations("betty.accountVisionSingapore.demand.families");
  const format = useFormatter();
  const count = (value: number | null | undefined) =>
    value === null || value === undefined ? null : formatCount(value);
  const caption = demand?.asOf
    ? t("caption", {
        date: format.dateTime(new Date(`${demand.asOf}T00:00:00Z`), {
          dateStyle: "long",
          timeZone: "UTC",
        }),
      })
    : t("captionNoDate");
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
    <Part title={t("title")} caption={caption}>
      <Matrix heads={heads}>
        {FAMILIES.map(({ slug, aspirational, unmapped }) => {
          const cells = demand?.families[slug];
          return (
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
              cells={[
                cells?.share == null
                  ? null
                  : format.number(cells.share / 100, { style: "percent" }),
                count(cells?.open),
                null,
                count(cells?.critical),
                count(cells?.over90),
                null,
                unmapped ? null : t(`rows.${slug}.pod`),
              ]}
            />
          );
        })}
      </Matrix>
    </Part>
  );
}

/** The toolset the framework covers, against the tools open roles ask for. Rows view only. */
function ToolsTable({ tools }: { tools: SingaporeRows["demand"]["tools"] }) {
  const t = useTranslations("betty.accountVisionSingapore.demand.tools");
  const heads = [t("columns.name"), t("columns.framework"), t("columns.open")];
  return (
    <Part title={t("title")}>
      <Matrix heads={heads}>
        {tools.map((tool) => (
          <Row key={tool.name} label={tool.name} cells={[tool.framework, null]} />
        ))}
      </Matrix>
    </Part>
  );
}

/** The plan ambition and the demand signal, by account, with the read of each. Rows view only. */
function AccountsTable({ accounts }: { accounts: SingaporeRows["demand"]["accounts"] }) {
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
        {accounts.map((account) => (
          <Row
            key={account.name}
            label={account.name}
            cells={[account.ambition ?? null, null, account.read]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** The flag-off demand read: how many accounts, and how many with a plan ambition. */
function AccountsAggregate({ counts }: { counts: SingaporeCounts["demand"] }) {
  const t = useTranslations("betty.accountVisionSingapore.demand.accounts");
  const withheld = useTranslations("betty.accountVisionSingapore.positioning.rivals.aggregate")(
    "withheld",
  );
  const cell = (value: TallyCell) => (value === null ? withheld : value);
  return (
    <Part title={t("aggregate.title")}>
      <Matrix heads={[null, t("aggregate.count")]}>
        <Row label={t("aggregate.total")} cells={[cell(counts.accounts)]} />
        <Row label={t("aggregate.withAmbition")} cells={[cell(counts.withAmbition)]} />
      </Matrix>
    </Part>
  );
}

/** The demand panel: families, then the tools and accounts (rows) or their counts (aggregate). */
function DemandSection({ view, demand }: { view: SingaporeView; demand?: SingaporeDemand | null }) {
  const t = useTranslations("betty.accountVisionSingapore.demand");
  return (
    <Panel testId="betty-account-vision-singapore-demand" heading={t("title")}>
      <FamiliesTable demand={demand} />
      {view.mode === "rows" ? (
        <>
          <ToolsTable tools={view.rows.demand.tools} />
          <AccountsTable accounts={view.rows.demand.accounts} />
        </>
      ) : (
        <AccountsAggregate counts={view.counts.demand} />
      )}
      <div className="border-t border-[var(--betty-border)] pt-4">
        <h4 className={CALLOUT}>{t("soWhat.title")}</h4>
      </div>
    </Panel>
  );
}

/** Where the rivals show up: each account, its class, and the firm that meets us there. Rows view only. */
function RivalsTable({ rivals }: { rivals: SingaporeRows["positioning"]["rivals"] }) {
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
        {rivals.map((rival) => (
          <Row
            key={rival.account}
            label={rival.account}
            cells={[
              t(`rivals.classes.${rival.tier}`),
              null,
              rival.advisory ?? null,
              rival.localIt ?? null,
              rival.globalIt ?? null,
              rival.price ?? null,
            ]}
          />
        ))}
      </Matrix>
    </Part>
  );
}

/** The flag-off rivals read: counts by class and in total, with no account or firm named. */
function RivalsAggregate({ counts }: { counts: SingaporeCounts }) {
  const t = useTranslations("betty.accountVisionSingapore.positioning");
  const withheld = t("rivals.aggregate.withheld");
  const heads = [
    t("rivals.columns.class"),
    t("rivals.aggregate.accounts"),
    t("rivals.columns.advisory"),
    t("rivals.columns.localIt"),
    t("rivals.columns.globalIt"),
    t("rivals.columns.price"),
  ];
  return (
    <Part title={t("rivals.title")} caption={t("rivals.caption")}>
      <Matrix heads={heads}>
        {counts.tiers.map(({ tier, ...tallied }) => (
          <Row
            key={tier}
            label={t(`rivals.classes.${tier}`)}
            cells={tallyCells(tallied, withheld)}
          />
        ))}
        <Row label={t("rivals.aggregate.total")} cells={tallyCells(counts.total, withheld)} />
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

/** How we position, and what to fix: the three position cards, then the two callouts. Rows view only. */
function PositionRead({ cards }: { cards: SingaporeRows["positioning"]["cards"] }) {
  const t = useTranslations("betty.accountVisionSingapore.positioning");
  return (
    <>
      <Part title={t("positionTitle")} caption={t("positionCaption")}>
        <div className="grid gap-4 md:grid-cols-3">
          <PositionCard group={t("cards.advisory.group")}>
            <PositionField label={t("cards.fields.where")}>{cards.advisory.where}</PositionField>
            <PositionField label={t("cards.fields.clients")}>
              {cards.advisory.clients}
            </PositionField>
            <PositionField label={t("cards.fields.position")}>
              <strong>{cards.advisory.positionStrong}</strong> {cards.advisory.positionText}
            </PositionField>
            <PositionField label={t("cards.fields.fix")}>{cards.advisory.fix}</PositionField>
          </PositionCard>
          <PositionCard group={t("cards.local.group")}>
            <PositionField label={t("cards.fields.where")}>{cards.local.where}</PositionField>
            <PositionField label={t("cards.fields.clients")}>{cards.local.clients}</PositionField>
          </PositionCard>
          <PositionCard group={t("cards.global.group")}>
            <PositionField label={t("cards.fields.where")}>{cards.global.where}</PositionField>
            <PositionField label={t("cards.fields.clients")}>{cards.global.clients}</PositionField>
            <PositionField label={t("cards.fields.fix")}>{cards.global.fix}</PositionField>
          </PositionCard>
        </div>
      </Part>
      <div className="grid gap-3 border-t border-[var(--betty-border)] pt-4 md:grid-cols-2">
        <h4 className={CALLOUT}>{t("callouts.strongest")}</h4>
        <h4 className={CALLOUT}>{t("callouts.exposed")}</h4>
      </div>
    </>
  );
}

/** The positioning panel: the rivals (rows) or their counts (aggregate), then the position read. */
function PositioningSection({ view }: { view: SingaporeView }) {
  const t = useTranslations("betty.accountVisionSingapore.positioning");
  return (
    <Panel testId="betty-account-vision-singapore-positioning" heading={t("title")}>
      {view.mode === "rows" ? (
        <>
          <RivalsTable rivals={view.rows.positioning.rivals} />
          <PositionRead cards={view.rows.positioning.cards} />
        </>
      ) : (
        <RivalsAggregate counts={view.counts} />
      )}
    </Panel>
  );
}

export function BettyAccountVisionSingapore({
  view,
  demand,
}: {
  view: SingaporeView;
  demand?: SingaporeDemand | null;
}) {
  const t = useTranslations("betty.accountVisionSingapore");
  return (
    <div className="grid min-w-0 gap-6">
      {view.mode === "aggregate" ? (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("rowsHeld")}</p>
      ) : null}
      <SnapshotSection rows={rowsOf(view)} />
      <DemandSection view={view} demand={demand} />
      <PositioningSection view={view} />
    </div>
  );
}
