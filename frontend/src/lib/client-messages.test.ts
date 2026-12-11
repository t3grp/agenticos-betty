import { beforeEach, describe, expect, it, vi } from "vitest";

const catalog = vi.hoisted(() => ({
  auth: { signIn: "a" },
  common: { ok: "c" },
  desktop: { onlyInApp: "d" },
  errors: { generic: "e" },
  invitations: { failure: { refusedTitle: "i" } },
  layout: { checkingAuthentication: "l" },
  mobile: { setup: { switchServer: "m" } },
  pages: { auth: { title: "p" } },
  start: { openStart: "Open" },
  stepUp: { title: "Verify it is you" },
  ui: { somethingWentWrong: "u" },
  agents: { list: "g" },
  publicForm: { go: "p" },
  betty: { secret: "b", tour: { steps: { x: "t" } } },
}));

vi.mock("next-intl/server", () => ({ getMessages: vi.fn(async () => catalog) }));

const session = vi.hoisted(() => ({ accessToken: null as string | null, valid: false }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (session.accessToken ? { value: session.accessToken } : undefined),
  }),
}));
vi.mock("@/lib/session-cookie", () => ({ ACCESS_TOKEN_COOKIE: "access-token" }));
vi.mock("@/lib/server-api", () => ({
  backendFetch: vi.fn(async () => {
    if (!session.valid) throw new Error("session refused");
    return { id: "user" };
  }),
}));

const access = vi.hoisted(() => ({ value: "granted" as string }));
vi.mock("@/lib/betty-access", () => ({ requireBetty: async () => access.value }));

import {
  GATED_NAMESPACES,
  PUBLIC_ROUTE_NAMESPACES,
  ROOT_NAMESPACES,
  SIGNED_OUT_CONSOLE_NAMESPACES,
  SIGN_IN_NAMESPACES,
  getConsoleMessages,
  getGatedMessages,
  getPublicRouteMessages,
  getRootMessages,
  omitNamespaces,
  pickNamespaces,
} from "./client-messages";

describe("client messages (#205)", () => {
  beforeEach(() => {
    session.accessToken = null;
    session.valid = false;
    access.value = "granted";
  });

  it("picks only the namespaces asked for, and skips one the catalog lacks", () => {
    expect(pickNamespaces(catalog, ["auth", "missing"])).toEqual({ auth: catalog.auth });
  });

  it("omits the named namespaces and keeps the rest", () => {
    expect(Object.keys(omitNamespaces(catalog, ["betty", "agents"])).sort()).toEqual(
      Object.keys(catalog).filter((name) => !["betty", "agents"].includes(name)).sort(),
    );
  });

  it("sends the root layout only the root namespaces", async () => {
    const messages = await getRootMessages();
    expect(Object.keys(messages).sort()).toEqual(
      ROOT_NAMESPACES.filter((name) => name in catalog).sort(),
    );
    expect(messages.stepUp).toEqual(catalog.stepUp);
  });

  it("adds a public route's own namespaces to the root's", async () => {
    expect(Object.keys(await getPublicRouteMessages("f")).sort()).toEqual(
      [...ROOT_NAMESPACES, ...PUBLIC_ROUTE_NAMESPACES.f]
        .filter((name) => name in catalog)
        .sort(),
    );
    expect(Object.keys(await getPublicRouteMessages("e")).sort()).toEqual(
      [...ROOT_NAMESPACES, ...PUBLIC_ROUTE_NAMESPACES.e]
        .filter((name) => name in catalog)
        .sort(),
    );
  });

  it.each(["dashboard", "viewer", "onboarding"] as const)(
    "sends only the auth guard namespaces to a signed-out %s layout",
    async (layout) => {
      expect(Object.keys(await getConsoleMessages(layout)).sort()).toEqual(
        [...SIGNED_OUT_CONSOLE_NAMESPACES[layout]].sort(),
      );
    },
  );

  it("sends only desktop fallback copy before a session is known", async () => {
    expect(Object.keys(await getConsoleMessages("desktop")).sort()).toEqual(
      [...SIGNED_OUT_CONSOLE_NAMESPACES.desktop].sort(),
    );
  });

  it("keeps signed-in namespaces behind a backend-confirmed session", async () => {
    session.accessToken = "access";
    session.valid = true;
    const messages = await getConsoleMessages("dashboard", { withBettyTour: true });
    expect(messages).toMatchObject({
      betty: { tour: catalog.betty.tour },
    });
    expect(Object.keys(messages).sort()).toEqual(
      [...Object.keys(catalog).filter((name) => name !== "betty"), "betty"].sort(),
    );
  });

  it("fails closed when the access cookie is not confirmed by the backend", async () => {
    session.accessToken = "expired";
    session.valid = false;
    expect(Object.keys(await getConsoleMessages("dashboard", { withBettyTour: true })).sort()).toEqual(
      [...SIGNED_OUT_CONSOLE_NAMESPACES.dashboard].sort(),
    );
  });

  it("sends no Betty tour when the catalog has no walkthrough copy", async () => {
    session.accessToken = "access";
    session.valid = true;
    const { getMessages } = await import("next-intl/server");
    vi.mocked(getMessages).mockResolvedValueOnce({ auth: { signIn: "a" } } as never);
    expect(await getConsoleMessages("dashboard", { withBettyTour: true })).toEqual({
      auth: { signIn: "a" },
    });
  });

  it("keeps the gated namespaces out of every shared set", async () => {
    for (const name of GATED_NAMESPACES) {
      expect(ROOT_NAMESPACES as readonly string[]).not.toContain(name);
      for (const names of Object.values(SIGNED_OUT_CONSOLE_NAMESPACES)) {
        expect(names as readonly string[]).not.toContain(name);
      }
      for (const extra of Object.values(PUBLIC_ROUTE_NAMESPACES)) {
        expect(extra as readonly string[]).not.toContain(name);
      }
    }
    for (const name of SIGN_IN_NAMESPACES) expect(ROOT_NAMESPACES).toContain(name);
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
