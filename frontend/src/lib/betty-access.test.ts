/**
 * @vitest-environment node
 *
 * The check runs on the server, in front of the Betty text (#205). Each case below
 * is a person the section must treat a particular way; the backend is faked at the
 * edge, answering as the real one does for that person in the Betty organisation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BETTY_PROBE_TABLE,
  bettyOrgId,
  canReadBettyData,
  readBettyAccess,
  requireBetty,
} from "./betty-access";
import { BackendApiError, backendFetch } from "./server-api";
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "./session-cookie";

const cookieJar = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieJar.values.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

vi.mock("./server-api", async () => {
  const actual = await vi.importActual<typeof import("./server-api")>("./server-api");
  return { ...actual, backendFetch: vi.fn() };
});

const fetchBackend = vi.mocked(backendFetch);

const BETTY_ORG = "5b0c5e9e-6a1e-4a54-9a63-1f3f5f0f9a11";
const TABLE_ID = "0d7f9d63-7c1e-4c53-8d1f-2a3b4c5d6e7f";

/** What the backend says to a caller who can read the Betty table. */
function backendAnswers(
  list: { id?: string; name?: string; archived_at?: string | null }[],
  opened: { id?: string } | null = { id: TABLE_ID },
) {
  fetchBackend.mockImplementation(async (endpoint: string) => {
    if (endpoint === "/api/v1/tables") return { items: list } as never;
    return opened as never;
  });
}

const bettyTable = { id: TABLE_ID, name: BETTY_PROBE_TABLE, archived_at: null };

function signIn(access = "access-token", refresh: string | null = "refresh-token") {
  cookieJar.values.set(ACCESS_TOKEN_COOKIE, access);
  if (refresh) cookieJar.values.set(REFRESH_TOKEN_COOKIE, refresh);
}

beforeEach(() => {
  cookieJar.values.clear();
  fetchBackend.mockReset();
  vi.stubEnv("BETTY_ORG_ID", BETTY_ORG);
  vi.stubEnv("BETTY_PROBE_TABLE_ID", TABLE_ID);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("who may be sent the Betty text", () => {
  it("a signed-out visitor is not asked about: no cookies, no backend call", async () => {
    expect(await readBettyAccess()).toBe("signed-out");
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("a fresh account with no organisation: the Betty organisation lists nothing for them", async () => {
    signIn();
    // The backend refuses an organisation the caller does not belong to.
    fetchBackend.mockRejectedValue(new BackendApiError(403, "Forbidden"));
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a personal workspace: the backend answers the Betty organisation with an empty list", async () => {
    signIn();
    backendAnswers([]);
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a member of the default organisation who holds tables:view but no Betty table grant", async () => {
    signIn();
    // Allowed to list tables, sees none of Betty's, or a look-alike name.
    backendAnswers([{ id: "other", name: "Betty · source_files (copy)", archived_at: null }]);
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a member cannot replace the pinned probe table by recreating its name", async () => {
    signIn();
    backendAnswers([{ id: "recreated-table", name: BETTY_PROBE_TABLE, archived_at: null }]);

    expect(await readBettyAccess()).toBe("denied");
    expect(fetchBackend).toHaveBeenCalledTimes(1);
  });

  it("a viewer of the default organisation: listing works, opening the table is refused", async () => {
    signIn();
    fetchBackend.mockImplementation(async (endpoint: string) => {
      if (endpoint === "/api/v1/tables") return { items: [bettyTable] } as never;
      throw new BackendApiError(403, "Forbidden");
    });
    expect(await readBettyAccess()).toBe("denied");
  });

  it("puts the table id in the path as one segment, whatever the backend sent", async () => {
    signIn();
    const odd = "../x?y=1#z";
    vi.stubEnv("BETTY_PROBE_TABLE_ID", odd);
    backendAnswers([{ ...bettyTable, id: odd }], { id: odd });

    expect(await readBettyAccess()).toBe("granted");

    expect(fetchBackend.mock.calls[1]?.[0]).toBe(`/api/v1/tables/${encodeURIComponent(odd)}`);
  });

  it("an API error is a no, not a yes and not a crash", async () => {
    signIn();
    fetchBackend.mockRejectedValue(new BackendApiError(500, "Internal Server Error"));
    expect(await readBettyAccess()).toBe("denied");
    fetchBackend.mockRejectedValue(new TypeError("fetch failed"));
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a granted user passes, and is asked as themselves in the Betty organisation", async () => {
    signIn("their-token");
    backendAnswers([bettyTable]);

    expect(await readBettyAccess()).toBe("granted");

    expect(fetchBackend).toHaveBeenCalledTimes(2);
    const [listCall, openCall] = fetchBackend.mock.calls;
    expect(listCall?.[0]).toBe("/api/v1/tables");
    expect(listCall?.[1]?.params).toMatchObject({ q: BETTY_PROBE_TABLE });
    expect(openCall?.[0]).toBe(`/api/v1/tables/${TABLE_ID}`);
    for (const [, options] of fetchBackend.mock.calls) {
      expect(options?.headers).toEqual({
        Authorization: "Bearer their-token",
        "X-Organization-Id": BETTY_ORG,
      });
      expect(options?.cache).toBe("no-store");
    }
  });
});

describe("closing when it cannot be sure", () => {
  it("no organisation set on the deployment: nobody is granted, and nothing is asked", async () => {
    vi.stubEnv("BETTY_ORG_ID", "");
    signIn();
    backendAnswers([bettyTable]);
    expect(await readBettyAccess()).toBe("denied");
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("no probe table id set on the deployment: nobody is granted, and nothing is asked", async () => {
    vi.stubEnv("BETTY_PROBE_TABLE_ID", "");
    signIn();
    backendAnswers([bettyTable]);

    expect(await readBettyAccess()).toBe("denied");
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("a setting that is not an organisation id is the same as none", async () => {
    vi.stubEnv("BETTY_ORG_ID", "betty");
    signIn();
    expect(await readBettyAccess()).toBe("denied");
    expect(bettyOrgId({ BETTY_ORG_ID: "../../x" })).toBeNull();
    expect(bettyOrgId({})).toBeNull();
    expect(bettyOrgId({ BETTY_ORG_ID: ` ${BETTY_ORG} ` })).toBe(BETTY_ORG);
  });

  it("an archived table does not count", async () => {
    signIn();
    backendAnswers([{ ...bettyTable, archived_at: "2026-01-01T00:00:00Z" }]);
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a table with another name does not count, even when it is the only one listed", async () => {
    signIn();
    backendAnswers([{ ...bettyTable, name: "Some other table" }]);
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a table that opens as another table does not count", async () => {
    signIn();
    backendAnswers([bettyTable], { id: "someone-elses" });
    expect(await readBettyAccess()).toBe("denied");
  });

  it("a listed table with no id, or an answer with no list, does not count", async () => {
    signIn();
    backendAnswers([{ name: BETTY_PROBE_TABLE }]);
    expect(await readBettyAccess()).toBe("denied");
    fetchBackend.mockResolvedValue(null as never);
    expect(await readBettyAccess()).toBe("denied");
    fetchBackend.mockResolvedValue({} as never);
    expect(await readBettyAccess()).toBe("denied");
  });

  it("finds the exact table when a full page of lookalikes comes first", async () => {
    signIn();
    const lookalikes = Array.from({ length: 100 }, (_, i) => ({
      id: `id-${i}`,
      name: `${BETTY_PROBE_TABLE}_old_${i}`,
      archived_at: null,
    }));
    fetchBackend.mockImplementation(
      async (endpoint: string, options?: { params?: Record<string, string> }) => {
        if (endpoint !== "/api/v1/tables") return { id: TABLE_ID } as never;
        return { items: options?.params?.skip === "0" ? lookalikes : [bettyTable] } as never;
      },
    );
    expect(await readBettyAccess()).toBe("granted");
    expect(fetchBackend.mock.calls[1]?.[1]?.params).toMatchObject({ skip: "100", limit: "100" });
  });

  it("stops after a few pages of lookalikes: not found is a no", async () => {
    signIn();
    const lookalikes = Array.from({ length: 100 }, (_, i) => ({ id: `id-${i}`, name: `x${i}` }));
    fetchBackend.mockResolvedValue({ items: lookalikes } as never);
    expect(await readBettyAccess()).toBe("denied");
    expect(fetchBackend).toHaveBeenCalledTimes(5);
  });

  it("an empty body from opening the table does not count", async () => {
    signIn();
    backendAnswers([bettyTable], null);
    expect(await readBettyAccess()).toBe("denied");
  });
});

describe("a session that has lapsed", () => {
  it("only a refresh cookie: the browser can renew it, so it is not a sign-out", async () => {
    cookieJar.values.set(REFRESH_TOKEN_COOKIE, "refresh-token");
    expect(await readBettyAccess()).toBe("session-expired");
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("an access token the backend refuses, with a refresh cookie: renew", async () => {
    signIn();
    fetchBackend.mockRejectedValue(new BackendApiError(401, "Unauthorized"));
    expect(await readBettyAccess()).toBe("session-expired");
  });

  it("an access token the backend refuses, and nothing to renew it with: signed out", async () => {
    signIn("stale", null);
    fetchBackend.mockRejectedValue(new BackendApiError(401, "Unauthorized"));
    expect(await readBettyAccess()).toBe("signed-out");
  });
});

describe("canReadBettyData", () => {
  it("passes the organisation to the backend as a header, never in the query", async () => {
    backendAnswers([bettyTable]);
    expect(await canReadBettyData("t", BETTY_ORG)).toBe("yes");
    expect(JSON.stringify(fetchBackend.mock.calls[0]?.[1]?.params)).not.toContain(BETTY_ORG);
  });
});

describe("requireBetty", () => {
  it("is the same check, read through React's per-request cache", async () => {
    signIn();
    backendAnswers([bettyTable]);
    // Outside a render React.cache does not memoise, but it must still answer.
    expect(await requireBetty()).toBe("granted");
  });
});
