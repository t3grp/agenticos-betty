import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureBootstrap, fixtureProfile } from "./fixtures";

const tables = vi.hoisted(() => ({ fetchBettyBootstrapFromTables: vi.fn() }));

vi.mock("./tables-source", () => ({
  fetchBettyBootstrapFromTables: tables.fetchBettyBootstrapFromTables,
}));

describe("betty api, fixture source (default)", () => {
  beforeEach(() => {
    tables.fetchBettyBootstrapFromTables.mockReset();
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
    await expect(mod.fetchBettyProfile()).resolves.toEqual(fixtureProfile());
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
    await expect(mod.fetchBettyProfile()).resolves.toEqual(fixtureProfile());
    expect(tables.fetchBettyBootstrapFromTables).not.toHaveBeenCalled();
  });
});
