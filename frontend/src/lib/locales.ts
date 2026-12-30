/**
 * Which locales exist, in one place both the app and the build config can read.
 *
 * `src/i18n.ts` pulls in `next-intl/server` and the whole English catalog, so
 * `next.config.ts` cannot import it to find out - which is how the moved-route
 * redirects came to hard-code `en|pl` and answer a German bookmark with a 404
 * while every other surface had been translated.
 *
 * It is also the only module browser code may take locales from. A browser file
 * that imports `@/i18n` puts the English catalog into a public script that anyone
 * can fetch signed out (#205), and `scripts/public-catalog-guard.test.ts` fails on it.
 *
 * The T3 fork ships English only. Upstream's Polish, German and Turkish
 * catalogs are deleted after every upstream sync (see `T3_FORK.md`).
 */
export const locales = ["en"] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/**
 * Locales upstream served and this fork does not. A bookmark or shared link
 * under one of these prefixes redirects to the same page in English.
 */
export const retiredLocales = [
  "pl",
  "de",
  "tr",
  "fr",
  "nl",
  "pt",
  "uk",
  "vi",
  "zh-hans",
  "zh-hant",
  "bg",
  "it",
  "ro",
] as const;

/** Whether a person can choose a language at all. Every language control hides when not. */
export const hasLocaleChoice: boolean = (locales as readonly string[]).length > 1;

/** The display label for a locale, safe to import from browser code. */
export function getLocaleLabel(locale: Locale): string {
  const labels: Record<Locale, string> = { en: "English" };
  return labels[locale];
}

/** The display flag for a locale, safe to import from browser code. */
export function getLocaleFlag(locale: Locale): string {
  const flags: Record<Locale, string> = { en: "🇬🇧" };
  return flags[locale];
}

/** A locale's flag and native name, with no leading space when it has no flag. */
export function getLocaleChoice(locale: Locale): string {
  const flag = getLocaleFlag(locale);
  return flag ? `${flag} ${getLocaleLabel(locale)}` : getLocaleLabel(locale);
}
