import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureBootstrap, fixtureProfile } from "./fixtures";

const api = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: api.get } }));

describe("betty api, fixture source (default)", () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("serves fixtures and never calls the API", async () => {
    const mod = await import("./api");
    expect(mod.BETTY_DATA_SOURCE).toBe("fixture");
    // generatedAt is stamped with the current time, so compare the data, not the meta.
    const bootstrap = await mod.fetchBettyBootstrap({ country: "TH", sector: "hps" });
    expect(bootstrap.data).toEqual(fixtureBootstrap("TH", "hps").data);
    await expect(mod.fetchBettyProfile()).resolves.toEqual(fixtureProfile());
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("betty api, api source", () => {
  beforeEach(() => {
    api.get.mockReset();
    vi.stubEnv("NEXT_PUBLIC_BETTY_DATA_SOURCE", "api");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("calls Lin's endpoints with the scope and the m1 profile", async () => {
    const mod = await import("./api");
    expect(mod.BETTY_DATA_SOURCE).toBe("api");

    api.get.mockResolvedValueOnce({ ok: true });
    await expect(mod.fetchBettyBootstrap({ country: "ID", sector: "big" })).resolves.toEqual({ ok: true });
    expect(api.get).toHaveBeenLastCalledWith("/betty/dashboard/bootstrap", {
      params: { country: "ID", sector: "big" },
    });

    api.get.mockResolvedValueOnce({ ok: true });
    await mod.fetchBettyProfile();
    expect(api.get).toHaveBeenLastCalledWith("/betty/dashboard/profiles", {
      params: { moduleId: "m1", profileName: "default" },
    });
  });
});
