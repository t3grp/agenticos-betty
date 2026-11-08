import { describe, expect, it } from "vitest";

import { bettyScopeQuery, normalizeCountry, normalizeSector, parseBettyScope } from "./scope";

describe("betty scope", () => {
  it("normalises country codes and falls back to Singapore", () => {
    expect(normalizeCountry("th")).toBe("TH");
    expect(normalizeCountry(" my ")).toBe("MY");
    expect(normalizeCountry("XX")).toBe("SG");
    expect(normalizeCountry(null)).toBe("SG");
  });

  it("maps the older hmps sector spelling to hps and falls back to all", () => {
    expect(normalizeSector("hmps")).toBe("hps");
    expect(normalizeSector("MNC")).toBe("mnc");
    expect(normalizeSector("nonsense")).toBe("all");
    expect(normalizeSector(undefined)).toBe("all");
  });

  it("reads the scope from URL params", () => {
    expect(parseBettyScope(new URLSearchParams("country=ID&sector=big"))).toEqual({
      country: "ID",
      sector: "big",
    });
    expect(parseBettyScope(new URLSearchParams(""))).toEqual({ country: "SG", sector: "all" });
  });

  it("writes both keys so a link reproduces the view", () => {
    expect(bettyScopeQuery({ country: "TH", sector: "hps" })).toBe("country=TH&sector=hps");
  });
});
