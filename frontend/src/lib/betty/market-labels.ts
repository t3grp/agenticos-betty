/** Reader labels for market data, which stores raw category keys ("DATA_ANALYTICS", "winning_from"). */

/** Acronyms and words with an inner capital keep their casing. */
const KEEP_CASE = /^(?:[A-Z0-9]{2,}s?|[A-Za-z]+[A-Z][A-Za-z]*)$/;

export function sentenceCase(value: string): string {
  const text = value.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  // Capitals throughout are a raw key, unless it is one short word that may be an acronym.
  const source =
    !/[a-z]/.test(text) && /[\s_]|^[A-Z]{6,}$/.test(value.trim()) ? text.toLowerCase() : text;
  let first = true;
  return source.replace(/[A-Za-z][A-Za-z0-9]*/g, (word) => {
    const cased = KEEP_CASE.test(word)
      ? word
      : first
        ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        : word.toLowerCase();
    first = false;
    return cased;
  });
}

const SECTOR_KEYS: Record<string, string> = {
  "mnc clients": "mnc",
  "health & public service": "hps",
  "banking-insurance-glc": "big",
};
/** Catalog key under `betty.market.sectors` for a stored sector tag, or null when it has none. */
export function sectorKey(value: string): string | null {
  return SECTOR_KEYS[value.trim().toLowerCase()] ?? null;
}

const DIRECTION_KEYS: Record<string, "gained" | "lost" | "balanced"> = {
  winning_from: "gained",
  inflow: "gained",
  losing_to: "lost",
  outflow: "lost",
  movement: "balanced",
};
export function directionKey(value: unknown): "gained" | "lost" | "balanced" | null {
  return (
    DIRECTION_KEYS[
      String(value ?? "")
        .trim()
        .toLowerCase()
    ] ?? null
  );
}

/** A bucket that records a missing attribute rather than a category. */
export function isNotStated(value: string): boolean {
  return /^(?:unspecified|unknown|not stated|not specified|n\/?a|none)$/i.test(value.trim());
}

/** Any remainder that is not a rank: missing attributes and the catch-all buckets. */
export function isRemainder(value: string): boolean {
  return (
    value.trim() === "" ||
    isNotStated(value) ||
    /^(?:others?|unmapped|not mapped|not-mapped|unclassified|unclustered)$/i.test(value.trim())
  );
}

/** A country name in the reader's language; text that is not a region code is returned as it is. */
export function regionName(locale: string, value: string): string {
  if (!/^[A-Z]{2}$/.test(value)) return value;
  return new Intl.DisplayNames([locale], { type: "region" }).of(value) ?? value;
}
