import { expect, it } from "vitest";

import { BETTY_AGENT_NAME, BETTY_SEED_IDS, findBettyAgent, isBettyConversation } from "./chat";

it("matches the seeded agent by its exact name", () => {
  expect(BETTY_AGENT_NAME).toBe("Betty");
  expect(
    findBettyAgent([
      { id: "a1", name: "Finance Analyst" },
      { id: "b2", name: "Betty" },
    ]),
  ).toEqual({ id: "b2", name: "Betty" });
  expect(findBettyAgent([{ id: "a1", name: "Finance Analyst" }])).toBeUndefined();
});

it("recognises a conversation Betty answered in", () => {
  expect(
    isBettyConversation(
      {
        id: "c1",
        created_at: "2026-11-21T00:00:00Z",
        updated_at: null,
        is_archived: false,
        agents: [{ id: "b2", slug: "betty", name: "Betty", has_avatar: false }],
      },
      "b2",
    ),
  ).toBe(true);
  expect(
    isBettyConversation(
      {
        id: "c2",
        created_at: "2026-11-21T00:00:00Z",
        updated_at: null,
        is_archived: false,
        agents: [{ id: "a1", slug: "finance", name: "Finance Analyst", has_avatar: false }],
      },
      "b2",
    ),
  ).toBe(false);
  expect(isBettyConversation(undefined, "b2")).toBe(false);
});

it("offers only the three seed prompts answerable from Tables-backed evidence", () => {
  expect(BETTY_SEED_IDS).toEqual(["attention", "gaps", "evidence"]);
});
