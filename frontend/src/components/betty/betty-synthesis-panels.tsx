"use client";
import { CircleDot, Target, TrendingUp, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { SynthesisData, SynthesisFundamental } from "@/lib/betty/synthesis";

import { CellText } from "./betty-aggregate-parts";
import { BettyMetrics } from "./betty-charts";
import { BettyState } from "./betty-state";
import type { ChapterContent, ReportChapter } from "./betty-synthesis-chapter";

type Section = ReportChapter["key"];
type Fact = { key: "signal" | "risk" | "queue" | "confidence"; value: ReactNode };

function CockpitReadout({ summary, facts }: { summary: string; facts: readonly Fact[] }) {
  const t = useTranslations("betty.synthesis.cockpit");
  return (
    <article className="betty-panel">
      <header>
        <div className="min-w-0 flex-[1_1_192px]">
          <h3>{t("title")}</h3>
          <p className="betty-panel-description">{summary}</p>
        </div>
        <p className="text-xs font-medium text-[var(--betty-text-muted)]">{t("backed")}</p>
      </header>
      <dl className="grid gap-3 md:grid-cols-2">
        {facts.map(({ key, value }) => (
          <div
            key={key}
            className="min-w-0 border-t border-[var(--betty-border)] pt-3 first:border-t-0 first:pt-0 md:border-t-0 md:border-l md:pt-0 md:pl-3 md:first:border-l-0 md:first:pl-0"
          >
            <dt className="text-xs font-medium text-[var(--betty-text-muted)]">{t(key)}</dt>
            <dd className="mt-1 text-sm font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function ReportPanel({
  title,
  eyebrow,
  icon: Icon,
  children,
}: {
  title: string;
  eyebrow: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <article className="betty-panel">
      <header>
        <h3 className="min-w-0 flex-[1_1_192px]">{title}</h3>
        <span className="flex shrink-0 items-center gap-2">
          <span className="betty-chip">{eyebrow}</span>
          <Icon aria-hidden="true" size={16} className="m-2 text-[var(--betty-accent-500)]" />
        </span>
      </header>
      <div className="grid min-w-0 gap-4">{children}</div>
    </article>
  );
}

function BasisTable({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: readonly string[];
  rows: readonly { key: string; cells: readonly ReactNode[] }[];
}) {
  return (
    <article className="betty-panel">
      <header>
        <h3>{title}</h3>
      </header>
      <div className="overflow-x-auto">
        <table className="betty-table text-left">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, cells: [name, ...rest] }) => (
              <tr key={key}>
                <th scope="row">{name}</th>
                {rest.map((cell, index) => (
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function PeerCards({ peers }: { peers: SynthesisData["peers"] }) {
  const t = useTranslations("betty.synthesis.peers");
  const tCountry = useTranslations("betty.countries");
  return (
    <ReportPanel title={t("title")} eyebrow={t("eyebrow")} icon={Target}>
      <ul className="grid min-w-0 gap-3 md:grid-cols-2">
        {peers.map((peer) => (
          <li key={peer.code} className="betty-panel grid gap-1">
            <p className="min-h-6 text-[13px] leading-[18px] font-medium text-[var(--betty-text-muted)]">
              {t("label", { country: tCountry(peer.code), code: peer.code })}
            </p>
            <p className="text-2xl font-semibold tabular-nums">
              <CellText cell={peer.share} />
            </p>
            <p className="flex flex-wrap justify-between gap-2 text-[13px] leading-[18px] text-[var(--betty-text-muted)]">
              <span>
                {t.rich("workforce", {
                  value: () => (
                    <strong className="tabular-nums">
                      <CellText cell={peer.headcount} />
                    </strong>
                  ),
                })}
              </span>
              <span className="font-medium text-[var(--betty-text)]">{t("readiness")}</span>
            </p>
          </li>
        ))}
      </ul>
    </ReportPanel>
  );
}

function FundamentalValue({ value }: { value: SynthesisFundamental["value"] }) {
  const t = useTranslations("betty.sourceCopy.synthesis.values");
  return value.kind === "sourceCopy" ? (
    <span data-words="">{t(value.key)}</span>
  ) : (
    <CellText cell={value} />
  );
}

/** The three chapters the report has figures for. The others read "Not available". */
export function useChapterContent(data: SynthesisData): Partial<Record<Section, ChapterContent>> {
  const t = useTranslations("betty.synthesis");
  const tCopy = useTranslations("betty.sourceCopy.synthesis");
  const tCountry = useTranslations("betty.countries");
  const review = tCopy("values.coverageReview");
  const basisTitle = (key: Section) => t("basis.title", { section: t(`chapters.${key}.label`) });
  const detail = (row: SynthesisFundamental) =>
    row.detailKey ? tCopy(`details.${row.detailKey}`) : row.detail;
  const readout = (
    key: "landscape" | "skills" | "market",
    signal: string,
    confidence: ReactNode,
  ) => (
    <CockpitReadout
      summary={t(`readouts.${key}.summary`)}
      facts={[
        { key: "signal", value: signal },
        { key: "risk", value: t(`readouts.${key}.risk`) },
        { key: "queue", value: t(`readouts.${key}.next`) },
        { key: "confidence", value: confidence },
      ]}
    />
  );
  const demand = data.hero.marketDemand;
  return {
    landscape: {
      readout: readout(
        "landscape",
        data.closestPeer
          ? t("readouts.landscape.signal", { country: tCountry(data.closestPeer) })
          : t("readouts.landscape.signalPending"),
        t("readouts.landscape.confidence", { count: data.peers.length }),
      ),
      visuals: <PeerCards peers={data.peers} />,
      basis: (
        <BasisTable
          title={basisTitle("landscape")}
          columns={["country", "code", "workforce", "readiness", "status", "share"].map((column) =>
            t(`basis.columns.${column}`),
          )}
          rows={data.peers.map((peer) => ({
            key: peer.code,
            cells: [
              tCountry(peer.code),
              peer.code,
              <CellText key="workforce" cell={peer.headcount} />,
              review,
              t("peers.status"),
              <CellText key="share" cell={peer.share} />,
            ],
          }))}
        />
      ),
    },
    skills: {
      readout: readout("skills", t("metrics.readinessDetail"), review),
      visuals: (
        <ReportPanel
          title={t("fundamentals.title")}
          eyebrow={t("fundamentals.eyebrow")}
          icon={CircleDot}
        >
          <BettyMetrics
            items={data.fundamentals.map((row) => ({
              key: row.label,
              label: tCopy(`fundamentals.${row.label}`),
              value: <FundamentalValue value={row.value} />,
              detail: detail(row),
            }))}
          />
        </ReportPanel>
      ),
      basis: (
        <BasisTable
          title={basisTitle("skills")}
          columns={["fundamental", "value", "evidence"].map((column) =>
            t(`basis.columns.${column}`),
          )}
          rows={data.fundamentals.map((row) => ({
            key: row.label,
            cells: [
              tCopy(`fundamentals.${row.label}`),
              <FundamentalValue key="value" value={row.value} />,
              detail(row),
            ],
          }))}
        />
      ),
    },
    market: {
      readout: readout("market", t("metrics.demandDetail"), <CellText cell={demand} />),
      visuals: (
        <ReportPanel title={t("market.title")} eyebrow={t("market.eyebrow")} icon={TrendingUp}>
          <BettyMetrics
            items={[
              {
                key: "demand",
                label: t("metrics.demand"),
                value: <CellText cell={demand} />,
                detail: t("metrics.demandDetail"),
              },
            ]}
          />
          <BettyState kind="empty" title={t("market.missing")}>
            {t("missing.note")}
          </BettyState>
        </ReportPanel>
      ),
      basis: (
        <BasisTable
          title={basisTitle("market")}
          columns={["signal", "value", "evidence"].map((column) => t(`basis.columns.${column}`))}
          rows={[
            {
              key: "demand",
              cells: [
                t("metrics.demand"),
                <CellText key="value" cell={demand} />,
                t("metrics.demandDetail"),
              ],
            },
          ]}
        />
      ),
    },
  };
}
