// Camera poses for the 3D tour. The wording lives in messages/en.json under
// betty.dataFlow.tour.steps and matches the isometric Guided tour, so both tabs tell the same story.

import { SOURCE_FILES } from "./business-catalog";

const ARRIVING = (route: string) =>
  SOURCE_FILES.filter((source) => source.arrives === route).length;

export type Vec3 = readonly [number, number, number];

export type TourStep = {
  id: string;
  /** Camera position and orbit target the view eases to when this step opens. */
  pose: { position: Vec3; target: Vec3 };
};

export const OVERVIEW_POSE: TourStep["pose"] = { position: [5, 17, 42], target: [3, 1, 0] };

export const ASK_STEP = 4;

export const TOUR_STEPS: readonly TourStep[] = [
  { id: "arrive", pose: { position: [-4, 10, 26], target: [-11.5, 0.2, 0] } },
  { id: "tables", pose: { position: [5, 10.5, 22], target: [0, 2.6, 0] } },
  { id: "documents", pose: { position: [-2.5, 8, 19], target: [-2.6, 1.8, 2] } },
  { id: "vectors", pose: { position: [5, 7, 17.5], target: [2.6, 1, 2] } },
  { id: "ask", pose: { position: [12, 9, 22], target: [18, 1.2, 4.5] } },
  { id: "read", pose: { position: [9, 13, 26], target: [9.5, 1.4, -1.5] } },
  { id: "answer", pose: { position: [12, 9, 21], target: [17, 1.4, 3] } },
];

/** Values for the "arrive" step body: how many source files reach Betty, and by which route. */
export const ARRIVE_VALUES = {
  total: SOURCE_FILES.length,
  batch: ARRIVING("batch"),
  upload: ARRIVING("upload"),
  builtIn: ARRIVING("built-in"),
};
