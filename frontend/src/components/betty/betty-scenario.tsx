"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { useBettyScenarioDrafts } from "@/hooks/use-betty-scenario-drafts";
import { detectDraftConflict, planningMix } from "@/lib/betty/planning";
import { planningJoiners } from "@/lib/betty/planning-derived";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyPlanning } from "./betty-planning";

/**
 * Scenario planning — mission control (source `scenario-mission-control`:
 * programme console first, headcount simulator one tab away). The workspace
 * below the panels is read-only: drafts are browser-local bookmarks of the
 * imported starting point, and server persistence + the planning API (12
 * routes in source) do not exist in BettyOS.
 */
export function BettyScenario() {
  return (
    <BettyPlanning moduleId="scenario">
      <BettyScenarioWorkspace />
    </BettyPlanning>
  );
}

function BettyScenarioWorkspace() {
  const t = useTranslations("betty.planning");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning("scenario", scope);
  const { drafts, saveDraft, deleteDraft, resolveConflict } = useBettyScenarioDrafts();
  if (query.isPending || query.isError || !query.data) return null;
  const data = query.data;
  const snapshot = data.snapshot;
  return (
    <section
      aria-label={t("missionControl.title")}
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <h2 className="mb-4 font-semibold">{t("missionControl.title")}</h2>
      <p className="mb-2 text-sm text-[var(--betty-text-muted)]">
        {t("missionControl.programmeNote")}
      </p>
      <p className="mb-4 text-sm text-[var(--betty-text-muted)]">
        {t("missionControl.headcountNote")}
      </p>
      <h3 className="mb-2 font-semibold">{t("drafts.title")}</h3>
      {drafts.length === 0 ? (
        <p className="mb-4 text-sm text-[var(--betty-text-muted)]">{t("drafts.empty")}</p>
      ) : (
        <ul className="mb-4 space-y-2 text-sm">
          {drafts.map((draft) => {
            const conflict = detectDraftConflict(draft, snapshot);
            return (
              <li key={draft.id} className="flex flex-wrap items-center gap-3">
                <span>{draft.name}</span>
                <span className="text-[var(--betty-text-muted)]">{draft.savedAt}</span>
                {conflict && (
                  <>
                    <span>{t("drafts.conflictTitle")}</span>
                    <button
                      type="button"
                      onClick={() => resolveConflict(draft.id, "mine", snapshot)}
                      className="rounded-lg border border-[var(--betty-border)] px-3 py-1 text-sm"
                    >
                      {t("drafts.keepMine")}
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveConflict(draft.id, "latest", snapshot)}
                      className="rounded-lg border border-[var(--betty-border)] px-3 py-1 text-sm"
                    >
                      {t("drafts.useLatest")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => deleteDraft(draft.id)}
                  className="rounded-lg border border-[var(--betty-border)] px-3 py-1 text-sm"
                >
                  {t("drafts.delete")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={() =>
          saveDraft({
            // i18n-exempt: Default browser-local draft label; the translated key betty.planning.drafts.name is owed in the shared catalog (see betty-docs/port-notes-c.md §5).
            name: `Draft ${drafts.length + 1}`,
            country: scope.country,
            snapshot,
            mix: planningMix(data),
            joiners: planningJoiners(data),
            assumptions: {
              country: scope.country,
              // i18n-exempt: Source simulator control value, not visible copy.
              horizon: "12 months",
              attrition: 0,
              leadTime: 0,
              confidence: "Medium",
            },
          })
        }
        className="rounded-lg border border-[var(--betty-border)] px-4 py-2 text-sm"
      >
        {t("drafts.save")}
      </button>
      <p className="mt-4 text-xs text-[var(--betty-text-muted)]">{t("drafts.pending")}</p>
    </section>
  );
}
