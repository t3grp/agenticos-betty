import { describe, expect, it, vi } from "vitest";

import { BettyTableError, readBettyRows } from "./tables-source";
import {
  BETTY_PROFILE_SCHEMA_VERSION,
  DEFAULT_BETTY_PROFILE_NAME,
  fetchBettyProfileFromTables,
  parseBettyProfilePayload,
} from "./profile";

vi.mock("./tables-source", () => ({
  readBettyRows: vi.fn(),
  BettyTableError: class extends Error {},
}));

const actor = "actor-1";
const item = {
  chartId: "m1-strategic-takeaways",
  title: "Strategic takeaways",
  description: "",
  visible: false,
  x: 0,
  y: 0,
  w: 12,
  h: 8,
};
const payload = {
  schemaVersion: BETTY_PROFILE_SCHEMA_VERSION,
  actorIdentifier: actor,
  profileName: DEFAULT_BETTY_PROFILE_NAME,
  moduleId: "m1",
  layoutItems: [item],
};

function tableRow(overrides: Record<string, unknown> = {}) {
  return {
    dashboard_profile_id: "row-1",
    actor_identifier: actor,
    profile_name: DEFAULT_BETTY_PROFILE_NAME,
    module_id: "m1",
    schema_version: BETTY_PROFILE_SCHEMA_VERSION,
    layout_payload: JSON.stringify(payload),
    ...overrides,
  } as never;
}

describe("parseBettyProfilePayload", () => {
  it("parses a JSON string payload for the matching actor and profile", () => {
    expect(
      parseBettyProfilePayload(JSON.stringify(payload), actor, DEFAULT_BETTY_PROFILE_NAME),
    ).toEqual([item]);
  });

  it("parses an object payload and strips the source-only config field", () => {
    const withConfig = { ...payload, layoutItems: [{ ...item, config: { collapsed: true } }] };
    expect(parseBettyProfilePayload(withConfig, actor, DEFAULT_BETTY_PROFILE_NAME)).toEqual([item]);
  });

  it("rejects a payload for another actor, another profile, or the wrong schema", () => {
    expect(parseBettyProfilePayload(payload, "actor-2", DEFAULT_BETTY_PROFILE_NAME)).toBeNull();
    expect(parseBettyProfilePayload(payload, actor, "Other profile")).toBeNull();
    expect(
      parseBettyProfilePayload(
        { ...payload, schemaVersion: "dashboard-layout-v2" },
        actor,
        DEFAULT_BETTY_PROFILE_NAME,
      ),
    ).toBeNull();
  });

  it("rejects unparsable JSON, a non-object, and an empty layout", () => {
    expect(parseBettyProfilePayload("{not json", actor, DEFAULT_BETTY_PROFILE_NAME)).toBeNull();
    expect(parseBettyProfilePayload(42, actor, DEFAULT_BETTY_PROFILE_NAME)).toBeNull();
    expect(
      parseBettyProfilePayload({ ...payload, layoutItems: [] }, actor, DEFAULT_BETTY_PROFILE_NAME),
    ).toBeNull();
  });
});

describe("fetchBettyProfileFromTables", () => {
  it("reads the saved m1 layout for the actor, filtered server-side", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce([tableRow()]);
    const response = await fetchBettyProfileFromTables(actor);
    expect(response?.storageStatus).toBe("saved");
    expect(response?.profile.layoutItems).toEqual([item]);
    expect(readBettyRows).toHaveBeenCalledWith(
      "dashboard_profiles",
      expect.objectContaining({
        filters: expect.arrayContaining([
          { column: "actor_identifier", op: "eq", value: actor },
          { column: "profile_name", op: "eq", value: DEFAULT_BETTY_PROFILE_NAME },
          { column: "module_id", op: "eq", value: "m1" },
          { column: "schema_version", op: "eq", value: BETTY_PROFILE_SCHEMA_VERSION },
        ]),
      }),
    );
  });

  it("returns null when there is no saved layout for the actor", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce([]);
    await expect(fetchBettyProfileFromTables(actor)).resolves.toBeNull();
  });

  it("returns null, never someone else's layout, when the stored payload does not validate", async () => {
    vi.mocked(readBettyRows).mockResolvedValueOnce([tableRow({ layout_payload: "{bad json" })]);
    await expect(fetchBettyProfileFromTables(actor)).resolves.toBeNull();
  });

  it("returns null when the profiles table is not imported yet, or lacks a column", async () => {
    vi.mocked(readBettyRows).mockRejectedValueOnce(
      new BettyTableError('"Betty · dashboard_profiles" is not in AgenticOS Tables'),
    );
    await expect(fetchBettyProfileFromTables(actor)).resolves.toBeNull();
    vi.mocked(readBettyRows).mockRejectedValueOnce(
      new BettyTableError('"Betty · dashboard_profiles" has no column "layout_payload"'),
    );
    await expect(fetchBettyProfileFromTables(actor)).resolves.toBeNull();
  });

  it("keeps any other read failure as an error", async () => {
    vi.mocked(readBettyRows).mockRejectedValueOnce(new Error("network down"));
    await expect(fetchBettyProfileFromTables(actor)).rejects.toThrow("network down");
  });
});
