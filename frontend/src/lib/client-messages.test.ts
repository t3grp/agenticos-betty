import { describe, expect, it, vi } from "vitest";

const catalog = vi.hoisted(() => ({
  auth: { signIn: "a" },
  common: { ok: "c" },
  agents: { list: "g" },
  publicForm: { go: "p" },
  betty: { secret: "b" },
}));

vi.mock("next-intl/server", () => ({ getMessages: vi.fn(async () => catalog) }));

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
      "publicForm",
    ]);
  });

  it("sends the root layout only the root namespaces", async () => {
    expect(Object.keys(await getRootMessages()).sort()).toEqual(["auth", "common"]);
  });

  it("adds a public route's own namespaces to the root's", async () => {
    expect(Object.keys(await getPublicRouteMessages("f")).sort()).toEqual([
      "auth",
      "common",
      "publicForm",
    ]);
    expect(Object.keys(await getPublicRouteMessages("e")).sort()).toEqual([
      "agents",
      "auth",
      "common",
    ]);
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

  it("hands the gated namespaces to a layout that asked for them", async () => {
    expect((await getGatedMessages()).betty).toEqual(catalog.betty);
  });
});
