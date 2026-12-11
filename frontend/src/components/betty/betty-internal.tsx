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

import { AggregatePanel, AggregateTableView, CellText, GatedNotice } from "./betty-aggregate-parts";

function InternalPanelView({ panel, data }: { panel: InternalPanel; data: InternalData }) {
  const t = useTranslations("betty.internal");
  const tCopy = useTranslations("betty.internalSourceCopy");
  const title = t(`panels.${panel.id}`);
  if (panel.status === "gated") {
    return (
      <AggregatePanel title={title} status="gated" reason="gated">
        <GatedNotice />
      </AggregatePanel>
    );
  }
  if (panel.id === "answers.questions") {
    return (
      <AggregatePanel title={title} status={panel.status} reason={panel.reason}>
        <dl className="grid gap-3">
          {data.questions.map((item) => (
            <div
              key={item.id}
              className="grid gap-1 border-t border-[var(--betty-border)] pt-3 first:border-t-0 first:pt-0"
            >
              <dt className="text-sm font-medium text-[var(--betty-text)]">
                {tCopy(`questions.${item.id}.prompt`)}
              </dt>
              <dd className="text-sm text-[var(--betty-text)]">
                {item.answer ?? tCopy(`questions.${item.id}.fallback`)}
              </dd>
              <dd className="text-xs text-[var(--betty-text-muted)]">
                {tCopy(`questions.${item.id}.source`)}
              </dd>
            </div>
          ))}
        </dl>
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
  const tAgg = useTranslations("betty.aggregate");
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
      {/* Provenance behind the freshness table: families covered, latest dates, files without a date. */}
      <dl className="grid gap-3 rounded-lg border border-[var(--betty-border)] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1">
          <dt className="text-xs text-[var(--betty-text-muted)]">{tAgg("columns.family")}</dt>
          <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
            {data.provenance.families}
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-[var(--betty-text-muted)]">
            {tAgg("columns.latestSnapshot")}
          </dt>
          <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
            <CellText
              cell={
                data.provenance.latestSnapshot === null
                  ? { kind: "notRecorded" }
                  : { kind: "value", text: data.provenance.latestSnapshot }
              }
            />
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-[var(--betty-text-muted)]">
            {tAgg("columns.latestIngested")}
          </dt>
          <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
            <CellText
              cell={
                data.provenance.latestIngested === null
                  ? { kind: "notRecorded" }
                  : { kind: "value", text: data.provenance.latestIngested }
              }
            />
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-[var(--betty-text-muted)]">{tAgg("columns.withoutDate")}</dt>
          <dd className="text-xl font-semibold text-[var(--betty-text)] tabular-nums">
            <CellText
              cell={
                data.provenance.filesWithoutDate === null
                  ? { kind: "withheld" }
                  : { kind: "value", text: String(data.provenance.filesWithoutDate) }
              }
            />
          </dd>
        </div>
      </dl>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {INTERNAL_PANELS.map((panel) => (
          <InternalPanelView key={panel.id} panel={panel} data={data} />
        ))}
      </div>
    </section>
  );
}
