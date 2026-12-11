import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureBootstrap } from "./fixtures";

const tables = vi.hoisted(() => ({ fetchBettyBootstrapFromTables: vi.fn() }));

vi.mock("./tables-source", () => ({
  fetchBettyBootstrapFromTables: tables.fetchBettyBootstrapFromTables,
}));

const ENV = "NEXT_PUBLIC_BETTY_DATA_SOURCE";

describe("betty api, default source (no env set)", () => {
  let saved: string | undefined;

  beforeEach(() => {
    saved = process.env[ENV];
    delete process.env[ENV];
    tables.fetchBettyBootstrapFromTables.mockReset();
    vi.resetModules();
  });

  afterEach(() => {
    if (saved === undefined) delete process.env[ENV];
    else process.env[ENV] = saved;
  });

  it("reads Tables, not fixtures", async () => {
    const mod = await import("./api");
    expect(mod.BETTY_DATA_SOURCE).toBe("tables");

    const scope = { country: "TH", sector: "hps" } as const;
    tables.fetchBettyBootstrapFromTables.mockResolvedValueOnce({ ok: true });
    await expect(mod.fetchBettyBootstrap(scope)).resolves.toEqual({ ok: true });
    expect(tables.fetchBettyBootstrapFromTables).toHaveBeenCalledWith(scope);
  });
});

describe("betty api, fixture source (opt-in)", () => {
  beforeEach(() => {
    tables.fetchBettyBootstrapFromTables.mockReset();
    vi.stubEnv(ENV, "fixture");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("serves fixtures and never reads Tables", async () => {
    const mod = await import("./api");
    expect(mod.BETTY_DATA_SOURCE).toBe("fixture");
    // generatedAt is stamped with the current time, so compare the data, not the meta.
    const bootstrap = await mod.fetchBettyBootstrap({ country: "TH", sector: "hps" });
    expect(bootstrap.data).toEqual(fixtureBootstrap("TH", "hps").data);
    const profile = await mod.fetchBettyProfile();
    expect(profile.profile.actorIdentifier).toBe("default");
    expect(profile.profile.layoutItems).toHaveLength(10);
    expect(profile.profile.layoutItems.every((item) => item.visible)).toBe(true);
    expect(profile.storageStatus).toBe("default");
    expect(tables.fetchBettyBootstrapFromTables).not.toHaveBeenCalled();
  });
});

describe("betty api, tables source", () => {
  beforeEach(() => {
    tables.fetchBettyBootstrapFromTables.mockReset();
    vi.stubEnv("NEXT_PUBLIC_BETTY_DATA_SOURCE", "tables");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds the bootstrap from Tables for the scope", async () => {
    const mod = await import("./api");
    expect(mod.BETTY_DATA_SOURCE).toBe("tables");

    const scope = { country: "ID", sector: "big" } as const;
    tables.fetchBettyBootstrapFromTables.mockResolvedValueOnce({ ok: true });
    await expect(mod.fetchBettyBootstrap(scope)).resolves.toEqual({ ok: true });
    expect(tables.fetchBettyBootstrapFromTables).toHaveBeenCalledWith(scope);
  });

  it("keeps the default m1 layout, since saved layouts are not mapped to Tables users yet", async () => {
    const mod = await import("./api");
    const profile = await mod.fetchBettyProfile();
    expect(profile.profile.actorIdentifier).toBe("default");
    expect(profile.profile.layoutItems).toHaveLength(10);
    expect(profile.profile.layoutItems.every((item) => item.visible)).toBe(true);
    expect(tables.fetchBettyBootstrapFromTables).not.toHaveBeenCalled();
  });
});
