"use client";

import { useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useAuth } from "@/hooks/use-auth";
import {
  useBettySettingsDataQuality,
  useBettySettingsDataSources,
} from "@/hooks/use-betty-settings";
import { formatBettyTimestamp } from "@/lib/betty/format";
import {
  SETTINGS_ADMIN_ROUTES,
  SETTINGS_ADMIN_TABS,
  resolveSettingsTab,
  visibleSettingsTabs,
  type BettySettingsAdminTabId,
  type BettySettingsTabId,
} from "@/lib/betty/settings";

const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function shortSha(value: string): string {
  return value.length > 12 ? value.slice(0, 12) : value;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-3 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function PendingPanel({ title, body, route }: { title: string; body: string; route?: string }) {
  return (
    <Panel title={title}>
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">{body}</p>
      {route && <code className="mt-2 block text-xs text-[var(--betty-text-muted)]">{route}</code>}
    </Panel>
  );
}

/**
 * The General tab's file-drop. Files can be picked or dropped and removed
 * again, but nothing is sent: there is no upload backend in BettyOS yet
 * (see the pending note), so the upload button stays disabled rather than
 * pretending to store anything.
 */
function GeneralPanel() {
  const t = useTranslations("betty.settings.general");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  function handleSelection(files: FileList | null) {
    const picked = files ? Array.from(files) : [];
    if (picked.length > 0) {
      setSelectedFiles((current) => {
        const merged = [...current];
        for (const file of picked) {
          if (
            !merged.some((existing) => existing.name === file.name && existing.size === file.size)
          )
            merged.push(file);
        }
        return merged;
      });
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="grid min-w-0 gap-4">
      <Panel title={t("title")}>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">{t("body")}</p>
        <div
          className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-5 text-center ${
            dragging ? "border-[var(--betty-accent-500)]" : "border-[var(--betty-border)]"
          }`}
        >
          <span className="text-sm font-medium">{t("prompt")}</span>
          <span className="text-xs text-[var(--betty-text-muted)]">{t("hint")}</span>
          <input
            ref={inputRef}
            type="file"
            multiple
            aria-label={t("prompt")}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(event) => handleSelection(event.target.files)}
            onDragEnter={() => setDragging(true)}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              handleSelection(event.dataTransfer.files);
            }}
            onDragOver={(event) => event.preventDefault()}
          />
        </div>
        {selectedFiles.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm text-[var(--betty-text-muted)]">
              {t("selected", { count: selectedFiles.length })}
            </p>
            <ul className="grid gap-1">
              {selectedFiles.map((file) => (
                <li
                  key={`${file.name}:${file.size}`}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 truncate">{file.name}</span>
                  <button
                    type="button"
                    aria-label={t("remove", { name: file.name })}
                    className="shrink-0 rounded-lg border border-[var(--betty-border)] px-2 py-1 text-xs"
                    onClick={() =>
                      setSelectedFiles((current) => current.filter((item) => item !== file))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <button
            type="button"
            disabled
            className="inline-flex min-h-9 items-center rounded-lg bg-[var(--betty-accent-500)] px-4 text-sm font-medium text-white opacity-60"
          >
            {t("upload")}
          </button>
        </div>
        <h3 className="text-sm font-semibold">{t("uploadPendingTitle")}</h3>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {t("uploadPendingBody")}
        </p>
      </Panel>
      <Panel title={t("agentNoteTitle")}>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {t("agentNoteBody")}
        </p>
      </Panel>
    </div>
  );
}

function DataSourcesPanel() {
  const t = useTranslations("betty.settings");
  const query = useBettySettingsDataSources();
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const rows = query.data;
  return (
    <Panel title={t("dataSources.title")}>
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {t("dataSources.body")}
      </p>
      {rows.length === 0 ? (
        <p role="status">{t("dataSources.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("dataSources.title")}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("dataSources.columns.family")}
                </th>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("dataSources.columns.file")}
                </th>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("dataSources.columns.snapshot")}
                </th>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("dataSources.columns.ingested")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("dataSources.columns.rows")}
                </th>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("dataSources.columns.sha")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.sourceFileId} className="border-t border-[var(--betty-border)]">
                  <td className="py-2 pr-2">{row.sourceFamily}</td>
                  <td className="py-2 pr-2 font-mono text-xs">{row.sourceFileId}</td>
                  <td className="py-2 pr-2">
                    {row.snapshotDate ? formatBettyTimestamp("en-SG", row.snapshotDate) : ""}
                  </td>
                  <td className="py-2 pr-2">
                    {row.ingestedAt ? formatBettyTimestamp("en-SG", row.ingestedAt) : ""}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {row.rawRowCount == null ? "" : counts.format(row.rawRowCount)}
                  </td>
                  <td className="py-2 font-mono text-xs">{shortSha(row.fileSha256)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {t("dataSources.pendingNote")}
      </p>
    </Panel>
  );
}

function DataDiscrepanciesPanel() {
  const t = useTranslations("betty.settings");
  const query = useBettySettingsDataQuality();
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError) return <p role="alert">{t("loadError")}</p>;
  const rows = query.data;
  return (
    <Panel title={t("discrepancies.title")}>
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {t("discrepancies.body")}
      </p>
      {rows.length === 0 ? (
        <p role="status">{t("discrepancies.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("discrepancies.title")}</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("discrepancies.columns.family")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("discrepancies.columns.rows")}
                </th>
                <th scope="col" className="pb-3 text-right font-normal">
                  {t("discrepancies.columns.findings")}
                </th>
                <th scope="col" className="pb-3 text-left font-normal">
                  {t("discrepancies.columns.status")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.sourceFamily} className="border-t border-[var(--betty-border)]">
                  <td className="py-2 pr-2">{row.sourceFamily}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {row.rawRowCount == null ? "" : counts.format(row.rawRowCount)}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {row.findingCount == null ? "" : counts.format(row.findingCount)}
                  </td>
                  <td className="py-2">{t(`discrepancies.status.${row.qualityStatus}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/**
 * Betty Settings (`/betty/settings`): the source's 11-tab surface, with the
 * tabs the platform can back reading from Tables and the rest as pending
 * panels. Tab choice follows `?tab=`, like the other Betty tabbed views.
 * Admin tabs render only for app admins, and only as stubs: their backend
 * APIs do not exist in BettyOS.
 */
export function BettySettings() {
  const t = useTranslations("betty.settings");
  const { user } = useAuth();
  const search = useSearchParams();
  const urlTab = search.get("tab");
  const visible = visibleSettingsTabs(user?.is_app_admin === true);
  const [selectedTab, setSelectedTab] = useState<BettySettingsTabId | null>(null);
  const [lastUrlTab, setLastUrlTab] = useState(urlTab);
  if (lastUrlTab !== urlTab) {
    setLastUrlTab(urlTab);
    setSelectedTab(null);
  }
  const activeTab = resolveSettingsTab(selectedTab ?? urlTab, visible);

  function setActiveTab(tab: BettySettingsTabId) {
    setSelectedTab(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }

  return (
    <section className="grid gap-6 text-[var(--betty-text)]">
      <div className="flex flex-wrap gap-2" aria-label={t("sections")}>
        {visible.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === activeTab}
            aria-controls="betty-settings-panel"
            onClick={() => setActiveTab(tab)}
            className={`rounded-lg border px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${tab === activeTab ? "border-[var(--betty-series-1)] bg-[var(--betty-series-1)] text-white" : "border-[var(--betty-border)] bg-[var(--betty-surface)]"}`}
          >
            {t(`tabs.${tab}`)}
          </button>
        ))}
      </div>
      <div id="betty-settings-panel">
        {activeTab === "general" && <GeneralPanel />}
        {activeTab === "data-sources" && <DataSourcesPanel />}
        {activeTab === "knowledge-base" && (
          <PendingPanel
            title={t("knowledgeBase.pendingTitle")}
            body={t("knowledgeBase.pendingBody")}
          />
        )}
        {activeTab === "missing-data" && (
          <PendingPanel title={t("missingData.pendingTitle")} body={t("missingData.pendingBody")} />
        )}
        {activeTab === "data-discrepancies" && <DataDiscrepanciesPanel />}
        {(SETTINGS_ADMIN_TABS as readonly BettySettingsTabId[]).includes(activeTab) && (
          <PendingPanel
            title={t("admin.pendingTitle")}
            body={t("admin.pendingBody", {
              endpoint: t(`admin.endpoints.${activeTab as BettySettingsAdminTabId}`),
            })}
            route={SETTINGS_ADMIN_ROUTES[activeTab as BettySettingsAdminTabId].join(" + ")}
          />
        )}
      </div>
    </section>
  );
}
