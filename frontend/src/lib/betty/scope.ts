import type { BettyCountryCode, BettySectorScope } from "./types";

/**
 * Scope filters for the Betty section: country and sector, kept in the URL
 * (`?country=SG&sector=all`) so a link reproduces the view.
 *
 * Country labels follow betty-next's COUNTRY_LABELS (src/contracts/country.ts).
 * Sector labels follow SECTOR_FILTER_OPTIONS (components/betty/shell/scope-filters
 * in betty-next). Ours are the only copy here; the labels are i18n keys.
 */

export const BETTY_COUNTRIES: ReadonlyArray<{
  code: BettyCountryCode;
  labelKey: string;
}> = [
  { code: "SG", labelKey: "countries.SG" },
  { code: "TH", labelKey: "countries.TH" },
  { code: "MY", labelKey: "countries.MY" },
  { code: "ID", labelKey: "countries.ID" },
];

export const BETTY_SECTORS: ReadonlyArray<{
  value: BettySectorScope;
  labelKey: string;
}> = [
  { value: "all", labelKey: "sectors.all" },
  { value: "hps", labelKey: "sectors.hps" },
  { value: "mnc", labelKey: "sectors.mnc" },
  { value: "big", labelKey: "sectors.big" },
];

export const DEFAULT_BETTY_COUNTRY: BettyCountryCode = "SG";
export const DEFAULT_BETTY_SECTOR: BettySectorScope = "all";

export type BettyScope = {
  country: BettyCountryCode;
  sector: BettySectorScope;
};

export function normalizeCountry(value: string | null | undefined): BettyCountryCode {
  const code = value?.trim().toUpperCase();
  const match = BETTY_COUNTRIES.find((country) => country.code === code);
  return match ? match.code : DEFAULT_BETTY_COUNTRY;
}

/** `hmps` is the older spelling of `hps` in betty-next's URLs. */
export function normalizeSector(value: string | null | undefined): BettySectorScope {
  const sector = value?.trim().toLowerCase();
  if (sector === "hmps") return "hps";
  const match = BETTY_SECTORS.find((option) => option.value === sector);
  return match ? match.value : DEFAULT_BETTY_SECTOR;
}

type ParamReader = { get(name: string): string | null };

export function parseBettyScope(params: ParamReader): BettyScope {
  return {
    country: normalizeCountry(params.get("country")),
    sector: normalizeSector(params.get("sector")),
  };
}

/** Query string for a scope, without the leading "?". Always both keys, so a link is explicit. */
export function bettyScopeQuery(scope: BettyScope): string {
  const params = new URLSearchParams({ country: scope.country, sector: scope.sector });
  return params.toString();
}
