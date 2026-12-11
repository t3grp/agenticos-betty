"use client";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";

import { useBettySynthesis } from "@/hooks/use-betty-synthesis";
import type { AggregateCell } from "@/lib/betty/native-aggregate";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  isSynthesisTableId,
  SYNTHESIS_ALL_COUNTRY_PANELS,
  SYNTHESIS_PANELS,
  SYNTHESIS_SEA_CARD_PANELS,
  type SynthesisData,
  type SynthesisPanel,
} from "@/lib/betty/synthesis";

import {
  AggregatePanel,
  AggregateTableView,
  CellText,
  GatedNotice,
  MetricCard,
} from "./betty-aggregate-parts";

/**
 * The report's blocks, in source order (`country-report-view.tsx`: hero, scores,
 * signals, peers, trends, intelligence, fundamentals, the seven chapters,
 * conclusion). The nav links each block to its first panel.
 */
const SYNTHESIS_BLOCKS: readonly { id: string; firstPanel: string }[] = [
  { id: "hero", firstPanel: "hero.includedWorkforce" },
  { id: "score", firstPanel: "score.workforceShape" },
  { id: "signal", firstPanel: "signal.capabilityAdvantage" },
  { id: "peers", firstPanel: "peers.countries" },
  { id: "trends", firstPanel: "trends.rows" },
  { id: "intelligence", firstPanel: "intelligence.updates" },
  { id: "fundamentals", firstPanel: "fundamentals.rows" },
  { id: "chapter", firstPanel: "chapter.headcountMix" },
  { id: "conclusion", firstPanel: "conclusion.narrative" },
];

const SYNTHESIS_COUNTRIES = ["SG", "TH", "MY", "ID"] as const;

function heroCell(data: SynthesisData, id: string): AggregateCell | null {
  if (id === "hero.includedWorkforce") return data.hero.includedWorkforce;
  if (id === "hero.marketDemand") return data.hero.marketDemand;
  if (id === "hero.lastUpdated") return data.hero.lastUpdated;
  return null;
}

function SynthesisPanelView({ panel, data }: { panel: SynthesisPanel; data: SynthesisData }) {
  const t = useTranslations("betty.synthesis");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  const title = t(`panels.${panel.id}`);
  if (panel.status === "gated") {
    return (
      <AggregatePanel title={title} status="gated" reason="gated">
        <GatedNotice />
      </AggregatePanel>
    );
  }
  if (panel.id.startsWith("hero.")) {
    return (
      <MetricCard
        title={title}
        status={panel.status}
        reason={panel.reason}
        cell={heroCell(data, panel.id)}
      />
    );
  }
  if (panel.id === "fundamentals.rows") {
    return (
      <AggregatePanel title={title} status={panel.status} reason={panel.reason}>
        <dl className="grid gap-3">
          {data.fundamentals.map((row) => (
            <div
              key={row.label}
              className="grid gap-1 border-t border-[var(--betty-border)] pt-3 first:border-t-0 first:pt-0"
            >
              <dt className="text-xs text-[var(--betty-text-muted)]">
                {tSourceCopy(`synthesis.fundamentals.${row.label}`)}
              </dt>
              <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
                {row.value.kind === "sourceCopy" ? (
                  tSourceCopy(`synthesis.values.${row.value.key}`)
                ) : (
                  <CellText cell={row.value} />
                )}
              </dd>
              <dd className="text-sm text-[var(--betty-text-muted)]">
                {row.detailKey
                  ? tSourceCopy(`synthesis.details.${row.detailKey}`)
                  : row.detail}
              </dd>
            </div>
          ))}
        </dl>
      </AggregatePanel>
    );
  }
  const table = isSynthesisTableId(panel.id) ? data.tables[panel.id] : null;
  return (
    <AggregatePanel
      title={title}
      status={panel.status}
      reason={panel.reason}
      allCountries={isSynthesisTableId(panel.id) && SYNTHESIS_ALL_COUNTRY_PANELS.includes(panel.id)}
      includesSeaCards={
        isSynthesisTableId(panel.id) && SYNTHESIS_SEA_CARD_PANELS.includes(panel.id)
      }
    >
      {table === null ? null : <AggregateTableView table={table} caption={title} />}
    </AggregatePanel>
  );
}

/** The country report, as aggregate panels. Every panel of the source report appears, ported or not. */
export function BettySynthesis() {
  const t = useTranslations("betty.synthesis");
  const tBetty = useTranslations("betty");
  const tSourceCopy = useTranslations("betty.sourceCopy");
  const scope = parseBettyScope(useSearchParams());
  const query = useBettySynthesis(scope.country);
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const data = query.data;
  if (data === null) return <p role="status">{t("unavailable")}</p>;
  return (
    <section className="min-w-0 space-y-6">
      <header data-tour="betty-synthesis" className="grid gap-3">
        <h1 className="text-2xl font-semibold">
          {t("title", { country: tBetty(`countries.${scope.country}`) })}
        </h1>
        {/* The source report's country select; BettyOS scope is the same countries (?country=), MY included. */}
        <p className="flex flex-wrap gap-2">
          {SYNTHESIS_COUNTRIES.map((code) => (
            <a
              key={code}
              href={`?country=${code}&sector=all`}
              aria-current={scope.country === code ? "page" : undefined}
              className={
                scope.country === code
                  ? "rounded-full bg-[var(--betty-accent-500)] px-3 py-1 text-xs font-medium text-white"
                  : "rounded-full border border-[var(--betty-border)] px-3 py-1 text-xs font-medium text-[var(--betty-text)]"
              }
            >
              {tBetty(`countries.${code}`)}
            </a>
          ))}
        </p>
        <nav aria-label={tSourceCopy("synthesis.reportChapters")} className="flex flex-wrap gap-2">
          {SYNTHESIS_BLOCKS.map((block) => (
            <a
              key={block.id}
              href={`#betty-synthesis-${block.firstPanel}`}
              className="rounded-full border border-[var(--betty-border)] px-3 py-1 text-xs font-medium text-[var(--betty-accent-500)]"
            >
              {t(`panels.${block.firstPanel}`)}
            </a>
          ))}
        </nav>
      </header>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {SYNTHESIS_PANELS.map((panel) => (
          <div key={panel.id} id={`betty-synthesis-${panel.id}`} className="min-w-0 scroll-mt-24">
            <SynthesisPanelView panel={panel} data={data} />
          </div>
        ))}
      </div>
    </section>
  );
}
