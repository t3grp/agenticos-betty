"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useBettyPhase3Status } from "@/hooks/use-betty-phase3-extensions";
import {
  fetchKbIngestionSynthetic,
  KB_INGESTION_ACCEPT,
  KB_INGESTION_MAX_FILES,
  kbUnavailableReason,
  uploadKbIngestion,
  type KbIngestionData,
} from "@/lib/betty/phase3-kb-ingestion";
import type { Phase3Envelope } from "@/lib/betty/phase3-extensions";

/**
 * Betty Phase 3 knowledge-base ingestion (issue #387): upload synthetic
 * documents, see classification, spine mapping counts, quarantine and the
 * draft artifacts (executive brief, three reconciliations, exception
 * report) the workflow creates from them.
 *
 * Same gates as the extension panels: backend default-off renders an
 * unavailable state with no figures, and sign-off stays preview-only -
 * agents draft, named owner roles sign off outside this page. Uploading
 * persists and commits nothing; the backend discards the files.
 */

const CARD =
  "min-w-0 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6";
const MUTED = "text-sm leading-relaxed text-[var(--betty-text-muted)]";
const CHIP =
  "inline-flex items-center rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium";
const BUTTON =
  "min-h-9 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-4 text-sm font-medium disabled:opacity-60";

function IngestionResult({ data }: { data: KbIngestionData }) {
  const t = useTranslations("betty.phase3.kbIngestion");
  return (
    <div className="space-y-6">
      <p className={MUTED}>
        {t("totals", {
          documents: data.totals.documents,
          accepted: data.totals.rows_accepted,
          quarantined: data.totals.rows_quarantined,
          refused: data.totals.documents_refused,
        })}
      </p>
      {data.affordability_placeholder && (
        <p role="note" className="text-sm font-semibold">
          {t("placeholder")}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <caption className="sr-only">{t("documents.title")}</caption>
          <thead>
            <tr className="border-b border-[var(--betty-border)] text-[var(--betty-text-muted)]">
              <th scope="col" className="px-3 py-2 font-medium">
                {t("documents.file")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("documents.classifiedAs")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("documents.rows")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("documents.state")}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.documents.map((doc) => (
              <tr
                key={doc.filename}
                className="border-b border-[var(--betty-border)] last:border-0"
              >
                <td className="px-3 py-2 align-top break-all">{doc.filename}</td>
                <td className="px-3 py-2 align-top">
                  <span className={CHIP}>{doc.classified_as}</span>
                </td>
                <td className="px-3 py-2 align-top">
                  {t("documents.rowCounts", {
                    received: doc.rows_received,
                    accepted: doc.rows_accepted,
                    quarantined: doc.rows_quarantined,
                  })}
                </td>
                <td className="px-3 py-2 align-top">
                  {doc.refused ? doc.refusal_reason : t("documents.ingested")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        {data.reconciliations.map((rec) => (
          <article
            key={rec.id}
            className="min-w-0 rounded-xl border border-[var(--betty-border)] p-4"
          >
            <h3 className="text-sm font-semibold">{t(`reconciliations.${rec.id}`)}</h3>
            <p className={MUTED}>
              {t("reconciliations.summary", {
                leftLabel: rec.left_label,
                left: rec.left_total,
                rightLabel: rec.right_label,
                right: rec.right_total,
                variance: rec.variance_pct,
                ownerRole: rec.owner_role,
              })}
            </p>
            {rec.placeholder && <span className={CHIP}>{t("reconciliations.placeholder")}</span>}
            {rec.exceptions.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {rec.exceptions.map((exception) => (
                  <li key={exception} className="break-words">
                    {exception}
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>

      {data.exceptions.length > 0 && (
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t("exceptions.title")}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {data.exceptions.map((exception, index) => (
              <li key={`${exception.filename}-${index}`} className="break-words">
                {t("exceptions.item", {
                  filename: exception.filename,
                  reason: exception.reason,
                  ownerRole: exception.owner_role,
                })}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-4">
        <h3 className="text-sm font-semibold">{t("artifacts.title")}</h3>
        {data.artifacts.map((artifact) => (
          <article
            key={artifact.artifact_id}
            className="min-w-0 rounded-xl border border-[var(--betty-border)] p-4"
          >
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{artifact.title}</span>
              <span className={CHIP}>{t("artifacts.draft")}</span>
              <span className={CHIP}>
                {t("artifacts.owner", { ownerRole: artifact.owner_role })}
              </span>
            </p>
            <pre className="mt-3 overflow-x-auto text-sm whitespace-pre-wrap">
              {artifact.body_markdown}
            </pre>
          </article>
        ))}
      </div>
    </div>
  );
}

export function BettyPhase3KbIngestion() {
  const t = useTranslations("betty.phase3");
  const status = useBettyPhase3Status();
  const backendEnabled = status.data?.data.enabled === true;
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Phase3Envelope<KbIngestionData> | null>(null);

  async function run(request: () => Promise<Phase3Envelope<KbIngestionData>>) {
    setBusy(true);
    setError(null);
    try {
      setResult(await request());
    } catch {
      setError(t("kbIngestion.error"));
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <header>
      <h2 className="text-lg font-semibold">{t("kbIngestion.title")}</h2>
      <p className={MUTED}>{t("kbIngestion.body")}</p>
    </header>
  );

  const signOffPreview = (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled
        aria-disabled="true"
        title={t("extensions.signOffPreview.unavailable")}
        className={`${BUTTON} opacity-60`}
      >
        {t("extensions.signOffPreview.action")}
      </button>
      <p className={MUTED}>{t("extensions.signOffPreview.body")}</p>
    </div>
  );

  if (status.isPending) {
    return (
      <div className={`${CARD} space-y-4`}>
        {header}
        <p role="status">{t("loading")}</p>
      </div>
    );
  }

  if (status.isError || !backendEnabled) {
    const reason = status.isError ? kbUnavailableReason(status.error) : "disabled";
    const enableEnv = status.data?.data.enable_env ?? "";
    return (
      <div className={`${CARD} space-y-4`}>
        {header}
        <div role="note" className="space-y-2">
          <p className="text-sm font-semibold">{t("extensions.unavailable.title")}</p>
          <p className={MUTED}>{t(`extensions.unavailable.${reason}`)}</p>
          {reason === "disabled" && enableEnv && (
            <p className={MUTED}>
              {t("extensions.unavailable.enableEnv")} <code>{enableEnv}</code>
            </p>
          )}
        </div>
        {signOffPreview}
      </div>
    );
  }

  return (
    <div className={`${CARD} space-y-6`}>
      {header}

      <div className="space-y-3">
        <label className="block text-sm font-medium" htmlFor="betty-kb-ingestion-files">
          {t("kbIngestion.uploadLabel", { max: KB_INGESTION_MAX_FILES })}
        </label>
        <input
          id="betty-kb-ingestion-files"
          type="file"
          multiple
          accept={KB_INGESTION_ACCEPT}
          onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
          className="block w-full text-sm"
        />
        <p className={MUTED}>{t("kbIngestion.uploadHint")}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || files.length === 0}
            onClick={() => void run(() => uploadKbIngestion(files))}
            className={BUTTON}
          >
            {t("kbIngestion.ingest")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(fetchKbIngestionSynthetic)}
            className={BUTTON}
          >
            {t("kbIngestion.syntheticSample")}
          </button>
        </div>
        {busy && <p role="status">{t("kbIngestion.working")}</p>}
        {error && <p role="alert">{error}</p>}
      </div>

      {result && (
        <>
          <p className="flex flex-wrap gap-2">
            <span className={CHIP}>{t("extensions.syntheticBadge")}</span>
            <span className={CHIP}>{result.data_classification}</span>
            <span className={CHIP}>{t("extensions.draftBadge")}</span>
          </p>
          <IngestionResult data={result.data} />
        </>
      )}

      {signOffPreview}
    </div>
  );
}
