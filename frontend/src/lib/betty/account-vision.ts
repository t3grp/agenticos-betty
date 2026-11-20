import type { ActionData } from "./future-action";
import type { MarketData } from "./market";
import type { PlanningData } from "./planning";

/**
 * Account Vision — the composite module (source
 * `modules/account-vision-view.tsx` + parts + Singapore view), assembled from
 * M1/M2/M3/M4/M5/M7 loaders. It is built LAST because it depends on the other
 * modules: M4/M5 inputs come from this stream's market + planning data, while
 * M1/M2/M3/M7 inputs are pending (other streams / no loader). Sections whose
 * inputs are pending are marked pending — no figures are invented.
 */
export type AccountVisionSectionStatus = "present" | "partial" | "pending";
export type AccountVisionSectionId =
  "snapshot" | "whereWeWin" | "levers" | "scarcity" | "graduates" | "positioning" | "singapore";
export type AccountVisionSection = {
  id: AccountVisionSectionId;
  status: AccountVisionSectionStatus;
  /** Source loaders that feed the section, in Betty Next module order. */
  sources: string[];
};
export type AccountVisionData = { sections: AccountVisionSection[] };

export const ACCOUNT_VISION_SECTIONS: readonly AccountVisionSectionId[] = [
  "snapshot",
  "whereWeWin",
  "levers",
  "scarcity",
  "graduates",
  "positioning",
  "singapore",
];

export function emptyAccountVision(): AccountVisionData {
  return {
    sections: ACCOUNT_VISION_SECTIONS.map((id) => ({
      id,
      status: "pending" as const,
      sources:
        id === "snapshot"
          ? ["M1"]
          : id === "whereWeWin"
            ? ["M4"]
            : id === "levers"
              ? ["M5"]
              : id === "scarcity" || id === "graduates"
                ? ["M3"]
                : id === "positioning"
                  ? ["M4", "M5"]
                  : ["M1", "M2", "M3", "M4", "M5", "M7"],
    })),
  };
}

export function buildAccountVision(input: {
  market: MarketData;
  planning: PlanningData;
  action: ActionData;
}): AccountVisionData {
  const marketReady = Object.values(input.market.slices).some((rows) => rows.length > 0);
  const planningReady = Object.values(input.planning.slices).some((rows) => rows.length > 0);
  const data = emptyAccountVision();
  const set = (id: AccountVisionSectionId, status: AccountVisionSectionStatus) => {
    data.sections.find((section) => section.id === id)!.status = status;
  };
  // M4 market signals feed where-we-win; full fidelity also needs the M1 release payload.
  if (marketReady) set("whereWeWin", "partial");
  // M5 lever mix feeds buy/build/borrow/rent; full fidelity also needs M1/M3.
  if ((input.planning.slices.levers ?? []).length > 0) set("levers", "partial");
  // Market positioning draws on M4 + M5; the Asia Oceania rollup is not imported.
  if (marketReady || planningReady || input.action.available) set("positioning", "partial");
  return data;
}
