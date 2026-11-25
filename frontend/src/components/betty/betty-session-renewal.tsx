"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";

import { markRefreshed, refreshedRecently, withAuthLock } from "@/lib/auth-lock";
import { ROUTES } from "@/lib/constants";
import { defaultLocale } from "@/lib/locales";

/**
 * What a Betty page shows while the browser renews a lapsed session (#205).
 *
 * The access cookie lives 15 minutes, the refresh cookie a week. A visit after
 * the first and before the second reaches the server with a session it cannot yet
 * use, and the server will not send Betty text on a guess. So it sends this, which
 * has no words in it: it renews the session the way the rest of the console does
 * (under the same lock, so tabs do not spend the refresh cookie twice) and asks
 * for the page again. If the session is over, it goes to sign in.
 */
export function BettySessionRenewal() {
  const router = useRouter();
  const locale = useLocale();

  useEffect(() => {
    let cancelled = false;
    const signIn = () =>
      window.location.assign(locale === defaultLocale ? ROUTES.LOGIN : `/${locale}${ROUTES.LOGIN}`);
    withAuthLock(async () => {
      if (refreshedRecently()) return true;
      const res = await fetch("/api/auth/refresh", { method: "POST" });
      if (res.ok) markRefreshed();
      return res.ok;
    })
      .catch(() => false)
      .then((renewed) => {
        if (cancelled) return;
        if (renewed) router.refresh();
        else signIn();
      });
    return () => {
      cancelled = true;
    };
  }, [locale, router]);

  return <div aria-busy="true" />;
}
