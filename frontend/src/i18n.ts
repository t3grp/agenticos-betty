import { getRequestConfig } from "next-intl/server";

import { locales, defaultLocale, type Locale } from "./lib/locales";

import en from "../messages/en.json";
import { withEnglishUnderneath, type Messages as MergedMessages } from "./lib/merge-messages";

// Imported and re-exported rather than declared here: `next.config.ts` needs the
// same list and cannot import this file, which drags in next-intl and the whole
// English catalog. Fifty modules import these from `@/i18n`, so the name stays.
export { locales, defaultLocale, type Locale };

type Messages = MergedMessages;

export default getRequestConfig(async ({ requestLocale }) => {
  let locale = await requestLocale;

  if (!locale || !locales.includes(locale as Locale)) {
    locale = defaultLocale;
  }

  const messages = (await import(`../messages/${locale}.json`)).default as Messages;
  return { locale, messages: withEnglishUnderneath(en as Messages, messages) };
});

export function getLocaleLabel(locale: Locale): string {
  const labels: Record<Locale, string> = {
    en: "English",
    pl: "Polski",
    de: "Deutsch",
    tr: "Türkçe",
  };
  return labels[locale];
}

export function getLocaleFlag(locale: Locale): string {
  const flags: Record<Locale, string> = {
    en: "🇬🇧",
    pl: "🇵🇱",
    de: "🇩🇪",
    tr: "🇹🇷",
  };
  return flags[locale];
}
