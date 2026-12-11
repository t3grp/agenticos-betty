"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useLocale } from "next-intl";
import { notFound, useRouter } from "next/navigation";

import { markRefreshed, refreshedRecently, withAuthLock } from "@/lib/auth-lock";
import { ROUTES } from "@/lib/constants";
import { defaultLocale } from "@/lib/locales";

const TRIED_KEY = "session-renewal-tried-at";
/** A second visit to this page inside this window means the renewal changed nothing. */
const TRIED_WINDOW_MS = 30_000;

function triedJustNow(): boolean {
  try {
    const at = Number(sessionStorage.getItem(TRIED_KEY));
    const age = Date.now() - at;
    return Number.isFinite(at) && at > 0 && age >= 0 && age < TRIED_WINDOW_MS;
  } catch {
    return false;
  }
}

/** Whether the mark was kept: without it a refresh could not tell it had already tried. */
function setTried(): boolean {
  try {
    sessionStorage.setItem(TRIED_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

const never = () => () => {};

/**
 * What a console page shows while the browser renews a lapsed session (#205).
 *
 * The access cookie lives 15 minutes, the refresh cookie a week. A visit after
 * the first and before the second reaches the server with a session it cannot yet
 * use, and the server will not send Betty text on a guess. So it sends this, which
 * has no words in it: it renews the session the way the rest of the console does
 * (under the same lock, so tabs do not spend the refresh cookie twice) and asks
 * for the page again with `router.refresh()`, once. If the session is over, it goes
 * to sign in. If a new mount still receives this page, the renewal changed nothing:
 * it ends in the same plain 404 as any refused caller, with no text, rather than
 * an empty page that waits for good.
 */
export function SessionRenewal() {
  const locale = useLocale();
  const router = useRouter();
  // The server renders the empty page; in the browser, a page that comes back after a
  // renewal reads the mark that renewal left.
  const refused = useSyncExternalStore(never, triedJustNow, () => false);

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
        // With no way to remember the try, a refresh could repeat for good: sign in instead.
        if (!renewed || !setTried()) return signIn();
        router.refresh();
      });
    return () => {
      cancelled = true;
    };
  }, [locale, router]);

  if (refused) notFound();

  return <div aria-busy="true" />;
}
