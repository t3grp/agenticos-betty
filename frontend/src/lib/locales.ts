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
 */
export const locales = ["en", "pl", "de", "tr"] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

export function getLocaleLabel(locale: Locale): string {
  const labels: Record<Locale, string> = {
    en: "English",
    pl: "Polski",
    de: "Deutsch",
    tr: "T\u00fcrk\u00e7e",
  };
  return labels[locale];
}

export function getLocaleFlag(locale: Locale): string {
  const flags: Record<Locale, string> = {
    en: "\u{1F1EC}\u{1F1E7}",
    pl: "\u{1F1F5}\u{1F1F1}",
    de: "\u{1F1E9}\u{1F1EA}",
    tr: "\u{1F1F9}\u{1F1F7}",
  };
  return flags[locale];
}
