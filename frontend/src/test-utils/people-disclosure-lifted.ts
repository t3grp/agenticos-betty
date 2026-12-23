/**
 * `@/lib/betty/people-disclosure` with nothing withheld, for tests of the readers and pages kept
 * behind it: `vi.mock("@/lib/betty/people-disclosure", () => import("@/test-utils/people-disclosure-lifted"))`.
 * The policy itself is tested in `people-disclosure.test.ts`.
 */
export const isWithheldBettyModule = () => false;
export const isReleasedBettyTable = () => true;
export const isReleasedBettySlice = () => true;
export class PeopleDisclosureError extends Error {}
export const releasedSlices = () => null;
