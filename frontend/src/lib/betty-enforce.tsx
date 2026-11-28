import { notFound, redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { BettySessionRenewal } from "@/components/betty/betty-session-renewal";
import { requireBetty } from "@/lib/betty-access";
import { ROUTES } from "@/lib/constants";
import { defaultLocale } from "@/lib/locales";

/**
 * The check every Betty page and layout makes before it returns anything (#205).
 *
 * A layout does not stand in front of its pages: a client navigation asks the
 * server for the page segment alone and skips the layout, and the page's own
 * metadata and data are read whether or not the layout let anyone in. So the
 * layout, each page and each page's metadata all call this; the answer is read
 * once per request.
 *
 * - signed out: sent to sign in (a redirect, nothing of Betty in the answer);
 * - signed in and not allowed, or the check could not be made: a plain 404, which
 *   does not say that a Betty section exists;
 * - session lapsed but renewable: a component with no text that renews it;
 * - allowed: `null`, and the caller goes on.
 */
export async function enforceBetty(): Promise<ReactNode | null> {
  const access = await requireBetty();
  if (access === "granted") return null;
  if (access === "session-expired") return <BettySessionRenewal />;
  if (access === "signed-out") {
    const locale = await getLocale();
    redirect(locale === defaultLocale ? ROUTES.LOGIN : `/${locale}${ROUTES.LOGIN}`);
  }
  notFound();
}
