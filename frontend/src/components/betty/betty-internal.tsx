"use client";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";

import { useBettyInternal } from "@/hooks/use-betty-internal";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  INTERNAL_ALL_COUNTRY_PANELS,
  INTERNAL_COUNTRY,
  INTERNAL_PANELS,
  isInternalTableId,
  type InternalData,
  type InternalPanel,
} from "@/lib/betty/internal";

import { AggregatePanel, AggregateTableView, GatedNotice } from "./betty-aggregate-parts";

function InternalPanelView({ panel, data }: { panel: InternalPanel; data: InternalData }) {
  const t = useTranslations("betty.internal");
  const title = t(`panels.${panel.id}`);
  if (panel.status === "gated") {
    return (
      <AggregatePanel title={title} status="gated" reason="gated">
        <GatedNotice />
      </AggregatePanel>
    );
  }
  const table = isInternalTableId(panel.id) ? data.tables[panel.id] : null;
  return (
    <AggregatePanel
      title={title}
      status={panel.status}
      reason={panel.reason}
      allCountries={isInternalTableId(panel.id) && INTERNAL_ALL_COUNTRY_PANELS.includes(panel.id)}
    >
      {table === null ? null : <AggregateTableView table={table} caption={title} />}
    </AggregatePanel>
  );
}

/** Source Controls as aggregate panels. Row-level panels are gated on #100; each gap names its reason. */
export function BettyInternal() {
  const t = useTranslations("betty.internal");
  const scope = parseBettyScope(useSearchParams());
  const query = useBettyInternal(scope.country === INTERNAL_COUNTRY);
  if (scope.sector !== "all") return <p role="status">{t("scopeUnavailable")}</p>;
  if (scope.country !== INTERNAL_COUNTRY) return <p role="status">{t("unsupported")}</p>;
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const data = query.data;
  if (data === null) return <p role="status">{t("unavailable")}</p>;
  return (
    <section className="min-w-0 space-y-6">
      <header data-tour="betty-internal">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
      </header>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {INTERNAL_PANELS.map((panel) => (
          <InternalPanelView key={panel.id} panel={panel} data={data} />
        ))}
      </div>
    </section>
  );
}
