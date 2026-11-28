import { getRequestConfig } from "next-intl/server";

import { locales, defaultLocale, type Locale } from "./lib/locales";

import en from "../messages/en.json";
import { withEnglishUnderneath, type Messages as MergedMessages } from "./lib/merge-messages";

// Server only. This file imports the whole English catalog, so a browser file that
// imports it ships that catalog in a public script (#205). Browser code takes
// locales, labels and flags from `@/lib/locales`; `scripts/public-catalog-guard.test.ts`
// fails on an import of this file from anything a browser loads. Not re-exported
// from here on purpose: the old import must stop compiling.

type Messages = MergedMessages;

export default getRequestConfig(async ({ requestLocale }) => {
  let locale = await requestLocale;

  if (!locale || !locales.includes(locale as Locale)) {
    locale = defaultLocale;
  }

  const messages = (await import(`../messages/${locale}.json`)).default as Messages;
  return { locale, messages: withEnglishUnderneath(en as Messages, messages) };
});
