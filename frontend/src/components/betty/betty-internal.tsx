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
  type InternalPanelId,
} from "@/lib/betty/internal";
import { dateCell, type AggregateCell } from "@/lib/betty/native-aggregate";

import { AggregatePanel, AggregateTableView, CellText } from "./betty-aggregate-parts";
import { BettyMetrics } from "./betty-charts";
import { BettyPageSkeleton, BettyState } from "./betty-state";

function AgentAnswers({ questions }: { questions: InternalData["questions"] }) {
  const t = useTranslations("betty.internalSourceCopy.questions");
  return (
    <dl className="grid gap-3">
      {questions.map((item) => (
        <div
          key={item.id}
          className="grid gap-1 border-t border-[var(--betty-border)] pt-3 first:border-t-0 first:pt-0"
        >
          <dt className="text-sm font-medium">{t(`${item.id}.prompt`)}</dt>
          <dd className="text-sm">{item.answer ?? t(`${item.id}.fallback`)}</dd>
          <dd className="text-xs text-[var(--betty-text-muted)]">{t(`${item.id}.source`)}</dd>
        </div>
      ))}
    </dl>
  );
}

function InternalPanelView({ id, data }: { id: InternalPanelId; data: InternalData }) {
  const t = useTranslations("betty.internal");
  const title = t(`panels.${id}`);
  const table = isInternalTableId(id) ? id : null;
  return (
    <AggregatePanel
      title={title}
      allCountries={table !== null && INTERNAL_ALL_COUNTRY_PANELS.includes(table)}
      wide={table !== null && data.tables[table].columns.length > 2}
    >
      {id === "answers.questions" ? (
        <AgentAnswers questions={data.questions} />
      ) : table === null ? (
        <BettyState kind="planned" title={t("held.title")}>
          {t("held.note")}
        </BettyState>
      ) : (
        <AggregateTableView table={data.tables[table]} caption={title} />
      )}
    </AggregatePanel>
  );
}

/** Provenance behind the freshness table: families covered, latest dates, files without a date. */
function ProvenanceStrip({ provenance }: { provenance: InternalData["provenance"] }) {
  const t = useTranslations("betty.aggregate.columns");
  const files: AggregateCell =
    provenance.filesWithoutDate === null
      ? { kind: "withheld" }
      : { kind: "value", text: String(provenance.filesWithoutDate) };
  return (
    <BettyMetrics
      items={[
        { key: "families", label: t("family"), value: provenance.families },
        {
          key: "snapshot",
          label: t("latestSnapshot"),
          value: <CellText cell={dateCell(provenance.latestSnapshot)} />,
        },
        {
          key: "ingested",
          label: t("latestIngested"),
          value: <CellText cell={dateCell(provenance.latestIngested)} />,
        },
        { key: "files", label: t("withoutDate"), value: <CellText cell={files} /> },
      ]}
    />
  );
}

/** Source Controls: counts of the evidence behind Betty. Single records stay withheld. */
export function BettyInternal() {
  const t = useTranslations("betty.internal");
  const scope = parseBettyScope(useSearchParams());
  const query = useBettyInternal(scope.country === INTERNAL_COUNTRY);
  const missing = (note: string) => (
    <div className="betty-panel">
      <BettyState kind="empty" title={t("notAvailable")}>
        {note}
      </BettyState>
    </div>
  );
  if (scope.sector !== "all") return missing(t("scopeUnavailable"));
  if (scope.country !== INTERNAL_COUNTRY) return missing(t("unsupported"));
  if (query.isPending) return <BettyPageSkeleton label={t("loading")} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} onRetry={() => void query.refetch()} />
      </div>
    );
  const data = query.data;
  if (data === null) return missing(t("unavailable"));
  return (
    <section className="grid min-w-0 gap-4">
      <h1 data-tour="betty-internal" className="text-2xl font-semibold">
        {t("title")}
      </h1>
      <ProvenanceStrip provenance={data.provenance} />
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {INTERNAL_PANELS.map((id) => (
          <InternalPanelView key={id} id={id} data={data} />
        ))}
      </div>
    </section>
  );
}
