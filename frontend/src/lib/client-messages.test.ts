import { describe, expect, it, vi } from "vitest";

const catalog = vi.hoisted(() => ({
  auth: { signIn: "a" },
  common: { ok: "c" },
  stepUp: { title: "Verify it is you" },
  agents: { list: "g" },
  publicForm: { go: "p" },
  betty: { secret: "b", tour: { steps: { x: "t" } } },
}));

vi.mock("next-intl/server", () => ({ getMessages: vi.fn(async () => catalog) }));

const access = vi.hoisted(() => ({ value: "granted" as string }));
vi.mock("@/lib/betty-access", () => ({ requireBetty: async () => access.value }));

import {
  GATED_NAMESPACES,
  PUBLIC_ROUTE_NAMESPACES,
  ROOT_NAMESPACES,
  getAppMessages,
  getGatedMessages,
  getPublicRouteMessages,
  getRootMessages,
  omitNamespaces,
  pickNamespaces,
} from "./client-messages";

describe("client messages (#205)", () => {
  it("picks only the namespaces asked for, and skips one the catalog lacks", () => {
    expect(pickNamespaces(catalog, ["auth", "missing"])).toEqual({ auth: catalog.auth });
  });

  it("omits the named namespaces and keeps the rest", () => {
    expect(Object.keys(omitNamespaces(catalog, ["betty", "agents"]))).toEqual([
      "auth",
      "common",
      "stepUp",
      "publicForm",
    ]);
  });

  it("sends the root layout only the root namespaces", async () => {
    const messages = await getRootMessages();
    expect(Object.keys(messages).sort()).toEqual(["auth", "common", "stepUp"]);
    expect(messages.stepUp).toEqual(catalog.stepUp);
  });

  it("adds a public route's own namespaces to the root's", async () => {
    expect(Object.keys(await getPublicRouteMessages("f")).sort()).toEqual([
      "auth",
      "common",
      "publicForm",
      "stepUp",
    ]);
    expect(Object.keys(await getPublicRouteMessages("e")).sort()).toEqual([
      "agents",
      "auth",
      "common",
      "stepUp",
    ]);
  });

  it("adds only the walkthrough's Betty copy to the console's messages, and only when told to", async () => {
    expect(await getAppMessages({ withBettyTour: true })).toMatchObject({
      betty: { tour: catalog.betty.tour },
    });
    expect((await getAppMessages({ withBettyTour: true })).betty).toEqual({
      tour: catalog.betty.tour,
    });
    expect(Object.keys(await getAppMessages({ withBettyTour: false }))).not.toContain("betty");
  });

  it("sends no betty at all when the catalog has no walkthrough copy to add", async () => {
    const { getMessages } = await import("next-intl/server");
    vi.mocked(getMessages).mockResolvedValueOnce({ auth: { signIn: "a" } } as never);
    expect(await getAppMessages({ withBettyTour: true })).toEqual({ auth: { signIn: "a" } });
  });

  it("keeps the gated namespaces out of every shared set", async () => {
    expect(Object.keys(await getAppMessages())).not.toContain("betty");
    for (const name of GATED_NAMESPACES) {
      expect(ROOT_NAMESPACES as readonly string[]).not.toContain(name);
      for (const extra of Object.values(PUBLIC_ROUTE_NAMESPACES)) {
        expect(extra as readonly string[]).not.toContain(name);
      }
    }
  });

  it("hands the gated namespaces to a granted caller", async () => {
    access.value = "granted";
    expect((await getGatedMessages()).betty).toEqual(catalog.betty);
  });

  it.each(["signed-out", "session-expired", "denied"])(
    "refuses the gated namespaces to a caller who is %s, whatever layout asked",
    async (state) => {
      access.value = state;
      await expect(getGatedMessages()).rejects.toThrow("granted caller only");
      access.value = "granted";
    },
  );
});
