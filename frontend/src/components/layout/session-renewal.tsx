"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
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
 * for the page again with `router.refresh()`, once. If the session is over, regular
 * console pages go to sign in. The desktop shell refreshes after a 401 so its server
 * layout can return the signed-out message set; on other failures it stays blank.
 * If a new regular-page mount still receives this page, the renewal changed nothing:
 * it ends in the same plain 404 as any refused caller, with no text, rather than an
 * empty page that waits for good.
 */
export function SessionRenewal({ desktop = false }: { desktop?: boolean } = {}) {
  const locale = useLocale();
  const router = useRouter();
  const [blank, setBlank] = useState(false);
  // The server renders the empty page; in the browser, a page that comes back after a
  // renewal reads the mark that renewal left.
  const refused = useSyncExternalStore(never, triedJustNow, () => false);

  useEffect(() => {
    if (desktop && (refused || blank)) return;
    let cancelled = false;
    const signIn = () =>
      window.location.assign(locale === defaultLocale ? ROUTES.LOGIN : `/${locale}${ROUTES.LOGIN}`);
    withAuthLock(async () => {
      if (refreshedRecently()) return "refreshed" as const;
      const res = await fetch("/api/auth/refresh", { method: "POST" });
      if (res.ok) {
        markRefreshed();
        return "refreshed" as const;
      }
      return res.status === 401 ? ("unauthorized" as const) : ("failed" as const);
    })
      .catch(() => "failed" as const)
      .then((result) => {
        if (cancelled) return;
        if (desktop && result === "unauthorized") {
          // The refresh route clears both cookies on 401. Render this desktop
          // route again so its server layout can return the signed-out message set.
          setTried();
          router.refresh();
          return;
        }
        // Without a saved attempt marker, a later mount could repeat the refresh forever.
        if (result !== "refreshed" || !setTried()) {
          if (desktop) setBlank(true);
          else signIn();
          return;
        }
        router.refresh();
      });
    return () => {
      cancelled = true;
    };
  }, [blank, desktop, locale, refused, router]);

  if (desktop && (refused || blank)) return null;
  if (refused) notFound();

  return <div aria-busy="true" />;
}
