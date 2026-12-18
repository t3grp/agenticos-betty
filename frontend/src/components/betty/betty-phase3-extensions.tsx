"use client";

import { useTranslations } from "next-intl";

import { useBettyPhase3Extension, useBettyPhase3Status } from "@/hooks/use-betty-phase3-extensions";
import {
  normalizePhase3ExtensionData,
  phase3ExtensionById,
  Phase3UnavailableError,
  type Phase3ExtensionFeatureId,
  type Phase3ExtensionTable,
  type Phase3UnavailableReason,
} from "@/lib/betty/phase3-extensions";

/**
 * One panel for each of the twelve remaining Phase 3 features. Read-only:
 * the data layer exposes no write/preview caller, and the sign-off action
 * stays disabled with preview-only copy — agents draft, named owner roles
 * sign off outside this page, exactly as on the ATP sign-off tab.
 *
 * Unlike the first seven views (labelled TS fixture), these panels read
 * the backend synthetic envelope. When the backend is default-off, not
 * wired yet, or refuses the caller, the panel says so and shows no
 * figures at all — there is no fixture to fall back to.
 */

const CARD =
  "min-w-0 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6";
const MUTED = "text-sm leading-relaxed text-[var(--betty-text-muted)]";
const CHIP =
  "inline-flex items-center rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium";

function reasonOf(error: unknown): Phase3UnavailableReason {
  return error instanceof Phase3UnavailableError ? error.reason : "error";
}

function ExtensionTable({ table }: { table: Phase3ExtensionTable }) {
  const t = useTranslations("betty.phase3.extensions");
  return (
    <div className="min-w-0">
      {/* Section and column names are backend data keys, shown as sent. */}
      <h3 className="text-sm font-semibold">{table.name}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <caption className="sr-only">{table.name}</caption>
          <thead>
            <tr className="border-b border-[var(--betty-border)] text-[var(--betty-text-muted)]">
              {table.columns.map((column) => (
                <th key={column} scope="col" className="px-3 py-2 font-medium">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-[var(--betty-border)] last:border-0">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-3 py-2 align-top">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.truncated && <p className={MUTED}>{t("truncated")}</p>}
    </div>
  );
}

export function BettyPhase3Extension({ featureId }: { featureId: Phase3ExtensionFeatureId }) {
  const t = useTranslations("betty.phase3");
  const feature = phase3ExtensionById(featureId);
  const status = useBettyPhase3Status();
  const backendEnabled = status.data?.data.enabled === true;
  const query = useBettyPhase3Extension(featureId, backendEnabled);

  const header = (
    <header>
      <h2 className="text-lg font-semibold">{t(`extensions.features.${featureId}.title`)}</h2>
      <p className={MUTED}>{t(`extensions.features.${featureId}.body`)}</p>
    </header>
  );

  // Sign-off is preview-only on every Phase 3 panel: rendered disabled so
  // the owner gate is visible, never wired to a commit path.
  const signOffPreview = (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled
        aria-disabled="true"
        title={t("extensions.signOffPreview.unavailable")}
        className="min-h-9 rounded-lg border border-[var(--betty-border)] px-3 text-sm font-medium opacity-60"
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
    const reason: Phase3UnavailableReason = status.isError
      ? reasonOf(status.error)
      : "disabled";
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

  if (query.isPending) {
    return (
      <div className={`${CARD} space-y-4`}>
        {header}
        <p role="status">{t("loading")}</p>
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className={`${CARD} space-y-4`}>
        {header}
        <div role="note" className="space-y-2">
          <p className="text-sm font-semibold">{t("extensions.unavailable.title")}</p>
          <p className={MUTED}>{t(`extensions.unavailable.${reasonOf(query.error)}`)}</p>
        </div>
        {signOffPreview}
      </div>
    );
  }

  const envelope = query.data;
  const view = normalizePhase3ExtensionData(envelope.data);
  const sourceModules =
    envelope.source_modules.length > 0 ? envelope.source_modules.join(", ") : feature.moduleSlug;

  return (
    <div className={`${CARD} space-y-6`}>
      {header}

      {/* Synthetic labelling travels with the data: classification and
          source modules come from the backend envelope itself. */}
      <div role="note" className="space-y-1">
        <p className="flex flex-wrap gap-2">
          <span className={CHIP}>{t("extensions.syntheticBadge")}</span>
          <span className={CHIP}>{envelope.data_classification}</span>
          <span className={CHIP}>{t("extensions.draftBadge")}</span>
        </p>
        <p className={MUTED}>
          {t("extensions.provenance", { sourceModules, endpoint: feature.endpoint })}
        </p>
      </div>

      {view.summary.length > 0 && (
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {view.summary.map((entry) => (
            <div
              key={entry.key}
              className="min-w-0 rounded-xl border border-[var(--betty-border)] p-3"
            >
              <dt className="text-xs font-medium text-[var(--betty-text-muted)]">{entry.key}</dt>
              <dd className="mt-1 break-words text-sm font-semibold">{entry.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {view.tables.map((table) => (
        <ExtensionTable key={table.name} table={table} />
      ))}

      {view.lists.map((list) => (
        <div key={list.name} className="min-w-0">
          <h3 className="text-sm font-semibold">{list.name}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {list.items.map((item, index) => (
              <li key={index} className="break-words">
                {item}
              </li>
            ))}
          </ul>
          {list.truncated && <p className={MUTED}>{t("extensions.truncated")}</p>}
        </div>
      ))}

      {view.summary.length === 0 && view.tables.length === 0 && view.lists.length === 0 && (
        <p className={MUTED}>{t("extensions.empty")}</p>
      )}

      {view.provenance.length > 0 && (
        <p className={MUTED}>
          {view.provenance.map((entry) => `${entry.key}: ${entry.value}`).join(" · ")}
        </p>
      )}

      {signOffPreview}
    </div>
  );
}
