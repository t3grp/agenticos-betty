/**
 * The server-side answer to "may this caller see Betty?" (#205).
 *
 * The Betty text is client copy. Until this check ran, anyone who opened `/betty`
 * was sent all of it, signed in or not, and `BettyAccessGate` only hid it after it
 * had arrived. So the answer has to be found here, on the server, before the
 * `betty` namespace is put into the page.
 *
 * `tables:view` is not the test. A new account is a member or viewer of the
 * deployment's default organisation, and both hold `tables:view` for the tables
 * shared with them. The test is the thing the text is for: the caller can read the
 * Betty data itself. The backend answers that, for this caller, in the Betty
 * organisation (`BETTY_ORG_ID`): the server-configured probe table
 * (`BETTY_PROBE_TABLE_ID`) is in the caller's list and can be opened. The exact
 * name is a secondary check, so recreating it cannot replace the configured table.
 * The active organisation lives in browser storage, so the server cannot use it
 * and must be told which organisation is Betty's.
 *
 * Fails closed. Anything that is not a clear yes is denied: no organisation or
 * probe-table setting, an invalid organisation id, no session, a refused read, no
 * matching table, an archived one, or a table that opens as another. Operational
 * failures stay distinguishable so callers can log them without logging secrets.
 * Server-only: it reads the session cookie and reaches the backend directly, so
 * it must never be pulled into a client bundle.
 */

import { cookies } from "next/headers";
import { cache } from "react";

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/session-cookie";
import { BackendApiError, backendFetch } from "@/lib/server-api";

/**
 * - `granted`: the caller reads the Betty data; the text may be sent.
 * - `signed-out`: no session at all.
 * - `session-expired`: the short-lived access cookie is gone or was refused but a
 *   refresh cookie is there, so the browser can renew it and ask again.
 * - `denied`: signed in, and not allowed (or the check could not be made).
 */
export type BettyAccess = "granted" | "signed-out" | "session-expired" | "denied";

// i18n-exempt: the name of a table in AgenticOS Tables, a data key and not UI copy.
export const BETTY_PROBE_TABLE = "Betty · source_files";

/** The most the tables route returns at once, and how many pages are read for the probe. */
const LIST_PAGE = 100;
const MAX_LIST_PAGES = 5;

export type BettyDataAccess =
  | "yes"
  | "no"
  | "unauthenticated"
  | { failure: "backend"; status: number }
  | { failure: "unexpected" };

const ORG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface TableListAnswer {
  items?: { id?: string; name?: string; archived_at?: string | null }[];
}

/** The id of the Betty organisation, or null when this deployment has none set. */
export function bettyOrgId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.BETTY_ORG_ID?.trim();
  return id && ORG_ID.test(id) ? id : null;
}

/** The id of the Betty probe table, or null when this deployment has none set. */
function bettyProbeTableId(env: Record<string, string | undefined> = process.env): string | null {
  return env.BETTY_PROBE_TABLE_ID?.trim() || null;
}

/** Ask the backend, as this caller, in the Betty organisation. */
export async function canReadBettyData(
  accessToken: string,
  orgId: string,
): Promise<BettyDataAccess> {
  const probeTableId = bettyProbeTableId();
  if (!probeTableId) return "no";

  const headers = { Authorization: `Bearer ${accessToken}`, "X-Organization-Id": orgId };
  try {
    // `q` matches a name or a description anywhere in it and the answer is ordered by
    // name, so other tables can come first. Read pages until the pinned id and exact
    // name turn up, for a few pages at most; running out is a "no", never a "yes".
    let table: NonNullable<TableListAnswer["items"]>[number] | undefined;
    for (let page = 0; page < MAX_LIST_PAGES && !table; page++) {
      const list = await backendFetch<TableListAnswer>("/api/v1/tables", {
        headers,
        cache: "no-store",
        params: { q: BETTY_PROBE_TABLE, skip: String(page * LIST_PAGE), limit: String(LIST_PAGE) },
      });
      const items = list?.items ?? [];
      table = items.find(
        (item) => item.id === probeTableId && item.name === BETTY_PROBE_TABLE && !item.archived_at,
      );
      if (items.length < LIST_PAGE) break;
    }
    if (!table?.id) return "no";
    const opened = await backendFetch<{ id?: string }>(
      `/api/v1/tables/${encodeURIComponent(table.id)}`,
      {
        headers,
        cache: "no-store",
      },
    );
    return opened?.id === probeTableId ? "yes" : "no";
  } catch (error) {
    if (error instanceof BackendApiError) {
      if (error.status === 401) return "unauthenticated";
      if (error.status === 403) return "no";
      return { failure: "backend", status: error.status };
    }
    return { failure: "unexpected" };
  }
}

export async function readBettyAccess(): Promise<BettyAccess> {
  const jar = await cookies();
  const accessToken = jar.get(ACCESS_TOKEN_COOKIE)?.value;
  const hasRefresh = Boolean(jar.get(REFRESH_TOKEN_COOKIE)?.value);
  const orgId = bettyOrgId();

  if (!accessToken) return hasRefresh ? "session-expired" : "signed-out";
  if (!orgId) return "denied";

  const answer = await canReadBettyData(accessToken, orgId);
  if (answer === "yes") return "granted";
  if (answer === "unauthenticated") return hasRefresh ? "session-expired" : "signed-out";
  return "denied";
}

/**
 * Once per request: the layouts that need the answer ask, and the backend is
 * asked once. Never cached across requests, because the answer is the caller's.
 */
export const requireBetty = cache(readBettyAccess);
