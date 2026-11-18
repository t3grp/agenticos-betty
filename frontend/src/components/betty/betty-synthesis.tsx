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
  GatedNotice,
  MetricCard,
} from "./betty-aggregate-parts";

function heroCell(data: SynthesisData, id: string): AggregateCell | null {
  if (id === "hero.includedWorkforce") return data.hero.includedWorkforce;
  if (id === "hero.marketDemand") return data.hero.marketDemand;
  if (id === "hero.lastUpdated") return data.hero.lastUpdated;
  return null;
}

function SynthesisPanelView({ panel, data }: { panel: SynthesisPanel; data: SynthesisData }) {
  const t = useTranslations("betty.synthesis");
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
  const scope = parseBettyScope(useSearchParams());
  const query = useBettySynthesis(scope.country);
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const data = query.data;
  if (data === null) return <p role="status">{t("unavailable")}</p>;
  return (
    <section className="min-w-0 space-y-6">
      <header data-tour="betty-synthesis">
        <h1 className="text-2xl font-semibold">
          {t("title", { country: tBetty(`countries.${scope.country}`) })}
        </h1>
      </header>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {SYNTHESIS_PANELS.map((panel) => (
          <SynthesisPanelView key={panel.id} panel={panel} data={data} />
        ))}
      </div>
    </section>
  );
}
