"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyPlanning } from "@/hooks/use-betty-planning";
import { useBettyScenarioDrafts } from "@/hooks/use-betty-scenario-drafts";
import { detectDraftConflict } from "@/lib/betty/planning";
import { isReleasedBettyTable } from "@/lib/betty/people-disclosure";
import { parseBettyScope } from "@/lib/betty/scope";
import { BettyPlanning, type PlanningSimulatorState } from "./betty-planning";

/**
 * Scenario planning — mission control (source `scenario-mission-control`:
 * programme console first, headcount simulator one tab away). The workspace
 * below the panels is read-only: a draft is a browser-local copy of the
 * simulator inputs as the user has set them (lever mix, joiners, assumptions),
 * and server persistence + the planning API (12 routes in source) do not exist
 * in BettyOS. A draft holds a lever mix and a joiner count, so while the planning
 * figures are withheld nothing can be saved, and drafts saved earlier can only be deleted.
 */
export function BettyScenario() {
  if (!isReleasedBettyTable("agg_planning_native"))
    return (
      <BettyPlanning moduleId="scenario">
        <SavedDrafts />
      </BettyPlanning>
    );
  return (
    <BettyPlanning moduleId="scenario">
      {(simulator) => <BettyScenarioWorkspace simulator={simulator} />}
    </BettyPlanning>
  );
}

/** Drafts kept in this browser from before the figures were withheld, by name only. */
function SavedDrafts() {
  const t = useTranslations("betty.planning");
  const { drafts, deleteDraft } = useBettyScenarioDrafts();
  if (drafts.length === 0) return null;
  return (
    <section aria-label={t("drafts.title")} className="betty-panel">
      <h2 className="mb-2 font-semibold">{t("drafts.title")}</h2>
      <p className="mb-4 text-sm text-[var(--betty-text-muted)]">{t("drafts.withheldNote")}</p>
      <ul className="space-y-2 text-sm">
        {drafts.map((draft) => (
          <li key={draft.id} className="flex flex-wrap items-center gap-3">
            <span>{draft.name}</span>
            <span className="text-[var(--betty-text-muted)]">{draft.savedAt}</span>
            <button
              type="button"
              aria-label={`${t("drafts.delete")} ${draft.name}`}
              onClick={() => deleteDraft(draft.id)}
              className="rounded-lg border border-[var(--betty-border)] px-3 py-1 text-sm"
            >
              {t("drafts.delete")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BettyScenarioWorkspace({ simulator }: { simulator: PlanningSimulatorState }) {
  const t = useTranslations("betty.planning");
  const tCopy = useTranslations("betty.internalSourceCopy");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyPlanning("scenario", scope);
  const { drafts, saveDraft, deleteDraft, resolveConflict } = useBettyScenarioDrafts();
  if (query.isPending || query.isError || !query.data) return null;
  const data = query.data;
  const snapshot = data.snapshot;
  return (
    <section aria-label={t("missionControl.title")} className="betty-panel">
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
            name: tCopy("scenario.draftName", { number: drafts.length + 1 }),
            country: scope.country,
            snapshot,
            mix: simulator.mix,
            joiners: simulator.joiners,
            assumptions: simulator.assumptions,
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
