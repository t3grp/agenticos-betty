import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dynamic, GET } from "./route";
import { BackendApiError, backendFetch } from "@/lib/server-api";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";

vi.mock("@/lib/server-api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server-api")>("@/lib/server-api");
  return { ...actual, backendFetch: vi.fn() };
});

const BETTY_ORG_ID = "00000000-0000-4000-8000-000000000001";
const BETTY_TABLE_ID = "00000000-0000-4000-8000-000000000002";

function request(activeOrgId: string | null = BETTY_ORG_ID, token: string | null = "session") {
  const headers = new Headers();
  if (activeOrgId) headers.set("X-Organization-Id", activeOrgId);
  if (token) headers.set("Cookie", `${ACCESS_TOKEN_COOKIE}=${token}`);
  return new NextRequest("http://localhost/api/betty-app-availability", { headers });
}

async function availability(response: Response) {
  return (await response.json()) as { available?: boolean; code?: string };
}

beforeEach(() => {
  vi.stubEnv("BETTY_ORG_ID", BETTY_ORG_ID);
  vi.stubEnv("BETTY_PROBE_TABLE_ID", BETTY_TABLE_ID);
  vi.mocked(backendFetch).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/betty-app-availability", () => {
  it("returns only a boolean after the Betty data-access check succeeds", async () => {
    vi.mocked(backendFetch)
      .mockResolvedValueOnce({
        items: [{ id: BETTY_TABLE_ID, name: "Betty · source_files", archived_at: null }],
      })
      .mockResolvedValueOnce({ id: BETTY_TABLE_ID });

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: true });
    expect(dynamic).toBe("force-dynamic");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(vi.mocked(backendFetch)).toHaveBeenNthCalledWith(1, "/api/v1/tables", {
      headers: {
        Authorization: "Bearer session",
        "X-Organization-Id": BETTY_ORG_ID,
      },
      cache: "no-store",
      params: { q: "Betty · source_files", skip: "0", limit: "100" },
    });
    expect(vi.mocked(backendFetch)).toHaveBeenNthCalledWith(2, `/api/v1/tables/${BETTY_TABLE_ID}`, {
      headers: {
        Authorization: "Bearer session",
        "X-Organization-Id": BETTY_ORG_ID,
      },
      cache: "no-store",
    });
  });

  it("hides Betty when the active organization is different", async () => {
    const response = await GET(request("another-org"));

    expect(await availability(response)).toEqual({ available: false });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });

  it("returns 401 when the backend refuses the Betty data check", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(backendFetch).mockRejectedValue(new BackendApiError(401, "Unauthorized"));

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(await availability(response)).toEqual({ code: "NOT_AUTHENTICATED" });
    expect(logged).not.toHaveBeenCalled();
  });

  it("returns unavailable for a valid session from another org, even when it selects Betty", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(backendFetch).mockRejectedValue(new BackendApiError(403, "Forbidden"));

    const response = await GET(request(BETTY_ORG_ID, "valid-other-org-session"));

    expect(await availability(response)).toEqual({ available: false });
    expect(vi.mocked(backendFetch)).toHaveBeenCalledWith("/api/v1/tables", {
      headers: {
        Authorization: "Bearer valid-other-org-session",
        "X-Organization-Id": BETTY_ORG_ID,
      },
      cache: "no-store",
      params: { q: "Betty · source_files", skip: "0", limit: "100" },
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs a backend failure using only a safe status and fails closed", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(backendFetch).mockRejectedValue(
      new BackendApiError(503, "Unavailable", { token: "sensitive-backend-body" }),
    );

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: false });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith("Betty availability check failed", {
      failure: "backend",
      status: 503,
    });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("session");
    expect(JSON.stringify(logged.mock.calls)).not.toContain(BETTY_ORG_ID);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("sensitive-backend-body");
  });

  it("logs unexpected failures without exposing the error details", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(backendFetch).mockRejectedValue(new Error("session=secret; org=" + BETTY_ORG_ID));

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: false });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith("Betty availability check failed", {
      failure: "unexpected",
    });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(logged.mock.calls)).not.toContain(BETTY_ORG_ID);
  });

  it("fails closed when BETTY_ORG_ID is unset", async () => {
    delete process.env.BETTY_ORG_ID;

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: false });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });

  it("fails closed when BETTY_ORG_ID is invalid", async () => {
    vi.stubEnv("BETTY_ORG_ID", "not-an-organization-id");

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: false });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });

  it("does not return an affirmative result without a session", async () => {
    const response = await GET(request(BETTY_ORG_ID, null));

    expect(response.status).toBe(401);
    expect(await availability(response)).toEqual({ code: "NOT_AUTHENTICATED" });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });
});
