import "server-only";

import { createTranslator } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";

import { requireBetty } from "@/lib/betty-access";
import { readPrivateBettyMessages } from "@/lib/betty/private-runtime";

type BettyNamespace =
  | "betty.dataFlow"
  | "betty.help"
  | "betty.monthlyPerspective"
  | "betty.whatsNew";

/**
 * Resolve Betty's server-rendered copy only after the request passes the same
 * access check as the private-copy API. Missing or invalid private copy keeps
 * the synthetic public placeholders in place.
 */
export async function getBettyTranslator(namespace: BettyNamespace) {
  const access = await requireBetty();
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  const fallback = messages as Record<string, unknown>;
  let resolvedMessages = messages;

  if (access === "granted") {
    const result = readPrivateBettyMessages(process.env, fallback);
    if (result.status === "missing") {
      // i18n-exempt: generic diagnostic only; never include paths or file content.
      console.error("Betty private message source is missing");
    }
    if (result.status === "ready") {
      resolvedMessages = { ...fallback, betty: result.value } as typeof messages;
    }
  }

  return createTranslator({ locale, messages: resolvedMessages, namespace });
}
