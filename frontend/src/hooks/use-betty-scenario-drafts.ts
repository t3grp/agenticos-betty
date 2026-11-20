"use client";
import { useCallback, useState } from "react";
import {
  createScenarioDraft,
  resolveDraftConflict,
  type LeverMix,
  type ScenarioDraft,
} from "@/lib/betty/planning";
import type { ScenarioAssumptions } from "@/lib/betty/planning-simulator";

const STORAGE_KEY = "betty-scenario-drafts";

function loadDrafts(): ScenarioDraft[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ScenarioDraft[]) : [];
  } catch {
    // i18n-exempt: browser-only storage read; a corrupt entry means no drafts, not an error state.
    return [];
  }
}

function persist(drafts: ScenarioDraft[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // i18n-exempt: browser-only storage write; drafts stay in memory when storage is unavailable.
  }
}

/**
 * Scenario drafts, stored in this browser only. There is no planning API to
 * persist a scenario server-side, so a draft records the imported starting
 * point (scope, snapshot, lever mix, joiners) — edited simulator inputs stay
 * local-only and unsaved, as the planning view already states.
 */
export function useBettyScenarioDrafts() {
  const [drafts, setDrafts] = useState<ScenarioDraft[]>(() =>
    typeof window === "undefined" ? [] : loadDrafts(),
  );
  const saveDraft = useCallback(
    (input: {
      name: string;
      country: string;
      snapshot: string | null;
      mix: LeverMix | null;
      joiners: number | null;
      assumptions: ScenarioAssumptions;
    }) => {
      const draft = createScenarioDraft(input);
      setDrafts((current) => {
        const next = [...current, draft];
        persist(next);
        return next;
      });
      return draft;
    },
    [],
  );
  const deleteDraft = useCallback((id: string) => {
    setDrafts((current) => {
      const next = current.filter((draft) => draft.id !== id);
      persist(next);
      return next;
    });
  }, []);
  const resolveConflict = useCallback(
    (id: string, choice: "mine" | "latest", currentSnapshot: string | null) => {
      setDrafts((current) => {
        const next = current.flatMap((draft) => {
          if (draft.id !== id) return [draft];
          const resolved = resolveDraftConflict(draft, choice, currentSnapshot);
          return resolved ? [resolved] : [];
        });
        persist(next);
        return next;
      });
    },
    [],
  );
  return { drafts, saveDraft, deleteDraft, resolveConflict };
}
