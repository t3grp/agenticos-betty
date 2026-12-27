import "./betty-report.css";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

const HEAD = "text-xs font-semibold text-[var(--betty-text-muted)]";
const BLOCK =
  "grid min-w-0 content-start gap-3 border-t border-[var(--betty-border)] pt-4 text-[13px] leading-[18px]";
const NARROW = "grid min-w-0 gap-x-6 gap-y-4 md:grid-cols-2 xl:hidden";

/** The dash a cell shows when it holds no published value. Null reads as this everywhere. */
export function Blank() {
  const t = useTranslations("betty.accountVision");
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("blank")}</span>
    </>
  );
}

/** One slide: a panel named by its number and title, its subtitle as the description. */
export function Slide({
  number,
  testId,
  heading,
  subtitle,
  source,
  children,
}: {
  number: number;
  testId: string;
  heading: string;
  subtitle?: string;
  source?: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} aria-label={heading} className="betty-panel">
      <header>
        <div className="min-w-0">
          <h2>
            <span
              aria-hidden="true"
              className="mr-3 inline-grid size-7 place-items-center rounded-full bg-[color-mix(in_srgb,var(--betty-accent-500)_7%,transparent)] align-middle text-xs font-semibold tabular-nums"
            >
              {number}
            </span>
            {heading}
          </h2>
          {subtitle ? <p className="betty-panel-description">{subtitle}</p> : null}
        </div>
      </header>
      <div className="grid min-w-0 gap-4">
        {children}
        {source ? <p className="text-xs text-[var(--betty-text-faint)]">{source}</p> : null}
      </div>
    </section>
  );
}

export type MatrixRow = {
  key: string;
  label: ReactNode;
  cells: readonly ReactNode[];
  /** The value of the `lead` column, before the row's label. */
  lead?: string;
};

/** A table from `xl` up. Below that each row stacks as a block headed by its label. */
export function Matrix({
  label,
  heads: [first, ...heads],
  rows,
  lead,
  labelWidth,
}: {
  label: string;
  /** Column heads, the row labels' own first. A null head stays blank. */
  heads: readonly (string | null)[];
  rows: readonly MatrixRow[];
  /** The head of a narrow group column that stands before the row labels. */
  lead?: string;
  labelWidth?: string;
}) {
  return (
    <>
      <div className="hidden min-w-0 xl:block">
        <table aria-label={label} className="betty-vision-table">
          <thead>
            <tr>
              {lead ? (
                <th scope="col" className="w-[7%]">
                  {lead}
                </th>
              ) : null}
              <th scope="col" style={{ width: labelWidth }}>
                {first ?? <span className="sr-only">{label}</span>}
              </th>
              {heads.map((head, index) => (
                <th key={index} scope="col">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                {lead ? <td className="font-semibold">{row.lead}</td> : null}
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, index) => (
                  <td key={index}>{cell ?? <Blank />}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={NARROW}>
        {rows.map((row) => (
          <article key={row.key} className={BLOCK}>
            <header className="grid gap-1">
              {row.lead ? <p className={HEAD}>{row.lead}</p> : null}
              <h4 className="font-semibold">{row.label}</h4>
            </header>
            <dl className="grid gap-3">
              {row.cells.map((cell, index) => (
                <Field key={index} label={heads[index]}>
                  {cell ?? <Blank />}
                </Field>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </>
  );
}

export function Field({
  label,
  strong = false,
  children,
}: {
  label: ReactNode;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <dt className={HEAD}>{label}</dt>
      <dd className={strong ? "font-semibold" : undefined}>{children}</dd>
    </div>
  );
}

const BANDS = [
  ["from70", "bg-[var(--betty-accent-300)]"],
  ["from55", "bg-[var(--betty-accent-200)]"],
  ["from40", "bg-[var(--betty-accent-100)]"],
  ["from25", "bg-[var(--betty-accent-50)]"],
  ["below25", "border border-[var(--betty-accent-500)]"],
] as const;

/** The coverage grid: `rows` down, capabilities across, with the band legend under it. */
export function CoverageBlock({
  testId,
  heading,
  subtitle,
  capabilities,
  rows,
}: {
  testId: string;
  heading: string;
  subtitle?: string;
  capabilities: readonly string[];
  rows: readonly string[];
}) {
  const t = useTranslations("betty.accountVision.coverage.bands");
  return (
    <div
      role="group"
      aria-label={heading}
      data-testid={testId}
      className="grid min-w-0 gap-4 rounded-[10px] border border-[var(--betty-border)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">{heading}</h3>
        {subtitle ? <p className="text-xs text-[var(--betty-text-muted)]">{subtitle}</p> : null}
      </div>
      <div className="relative min-w-0 overflow-x-auto">
        <table aria-label={heading} data-coverage="" className="betty-vision-table min-w-[560px]">
          <thead>
            <tr>
              <th scope="col" className="w-[34%]">
                <span className="sr-only">{heading}</span>
              </th>
              {capabilities.map((capability) => (
                <th key={capability} scope="col">
                  {capability}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row}>
                <th scope="row">{row}</th>
                {capabilities.map((capability) => (
                  <td key={capability}>
                    <Blank />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label={t("label")} className="flex flex-wrap gap-x-4 gap-y-1">
        {BANDS.map(([band, tone]) => (
          <li
            key={band}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--betty-text-muted)]"
          >
            <span aria-hidden="true" className={`size-3 rounded-[4px] ${tone}`} />
            {t(band)}
          </li>
        ))}
      </ul>
    </div>
  );
}

const MARKETS = ["greaterChina", "southeastAsia", "anz"] as const;
const LEVERS = ["buy", "build", "borrow", "rent"] as const;
const SNAPSHOT = ["plan", "clientAsks", "skillsWin", "gaps"] as const;
const CAPABILITIES = [
  "digitalCore",
  "industry",
  "song",
  "supplyChain",
  "finance",
  "talent",
  "cyber",
] as const;
const SCARCITY = [
  { lever: "buy", skills: ["cyber", "coreBanking", "s4hana", "cloudAi", "industry"] },
  { lever: "build", skills: ["agenticAi", "dataPlatforms", "commercial"] },
  { lever: "borrow", skills: ["seniorLeaders"] },
  { lever: "rent", skills: ["surge"] },
] as const;
const GRADUATES = [
  "agentic",
  "dataEngineering",
  "digitalCore",
  "cyber",
  "industryDepth",
  "seniorLeadership",
  "analystPipeline",
] as const;

/** Four plan topics by market. On a phone each market is one block. */
export function SnapshotTable() {
  const t = useTranslations("betty.accountVision");
  const markets = MARKETS.map((market) => t(`markets.${market}`));
  return (
    <>
      <div className="hidden min-w-0 xl:block">
        <table aria-label={t("snapshot.title")} className="betty-vision-table">
          <thead>
            <tr>
              <th scope="col" className="w-[12%]">
                <span className="sr-only">{t("snapshot.title")}</span>
              </th>
              {markets.map((market) => (
                <th key={market} scope="col">
                  {market}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SNAPSHOT.map((row) => (
              <tr key={row}>
                <th scope="row">{t(`snapshot.rows.${row}`)}</th>
                {markets.map((market) => (
                  <td key={market}>
                    <Blank />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={NARROW}>
        {markets.map((market) => (
          <article key={market} className={BLOCK}>
            <h4 className="text-sm font-semibold">{market}</h4>
            <dl className="grid gap-3">
              {SNAPSHOT.map((row) => (
                <Field key={row} label={t(`snapshot.rows.${row}`)}>
                  <Blank />
                </Field>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </>
  );
}

export function AsiaOceaniaCoverage() {
  const t = useTranslations("betty.accountVision");
  return (
    <CoverageBlock
      testId="betty-account-vision-coverage"
      heading={t("coverage.heading")}
      subtitle={t("coverage.subtitle")}
      capabilities={CAPABILITIES.map((capability) => t(`coverage.rows.${capability}`))}
      rows={[t("markets.all"), ...MARKETS.map((market) => t(`markets.short.${market}`))]}
    />
  );
}

export function LeversTable() {
  const t = useTranslations("betty.accountVision");
  const cell = (
    <div className="grid gap-2">
      {(["plan", "demand", "move"] as const).map((part) => (
        <p key={part}>
          <strong className="font-semibold">{t(`levers.${part}`)}</strong> <Blank />
        </p>
      ))}
    </div>
  );
  return (
    <Matrix
      label={t("levers.title")}
      heads={[t("levers.lever"), ...MARKETS.map((market) => t(`markets.${market}`))]}
      labelWidth="12%"
      rows={LEVERS.map((lever) => ({
        key: lever,
        label: t(`levers.names.${lever}`),
        cells: MARKETS.map(() => cell),
      }))}
    />
  );
}

export function ScarcityTable() {
  const t = useTranslations("betty.accountVision");
  return (
    <Matrix
      label={t("scarcity.title")}
      heads={[
        t("scarcity.columns.skill"),
        t("scarcity.columns.demand"),
        t("scarcity.columns.supply"),
        t("scarcity.columns.moves"),
        t("scarcity.columns.soWhat"),
      ]}
      lead={t("levers.lever")}
      labelWidth="17%"
      rows={SCARCITY.flatMap(({ lever, skills }) =>
        skills.map((skill) => ({
          key: skill,
          lead: t(`levers.names.${lever}`),
          label: t(`scarcity.skills.${skill}`),
          cells: [null, null, null, null],
        })),
      )}
    />
  );
}

export function GraduatesTable() {
  const t = useTranslations("betty.accountVision");
  return (
    <Matrix
      label={t("graduates.title")}
      heads={[null, ...MARKETS.map((market) => t(`markets.short.${market}`))]}
      labelWidth="40%"
      rows={GRADUATES.map((row) => ({
        key: row,
        label: t(`graduates.rows.${row}`),
        cells: [null, null, null],
      }))}
    />
  );
}
