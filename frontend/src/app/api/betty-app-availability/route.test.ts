import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";
import { backendFetch } from "@/lib/server-api";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";

vi.mock("@/lib/server-api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server-api")>("@/lib/server-api");
  return { ...actual, backendFetch: vi.fn() };
});

const BETTY_ORG_ID = "00000000-0000-4000-8000-000000000001";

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
  vi.mocked(backendFetch).mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/betty-app-availability", () => {
  it("returns only a boolean after the backend confirms Betty-org membership", async () => {
    vi.mocked(backendFetch).mockResolvedValue({ id: BETTY_ORG_ID });

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(vi.mocked(backendFetch)).toHaveBeenCalledWith(
      `/api/v1/orgs/${BETTY_ORG_ID}`,
      {
        headers: { Authorization: "Bearer session" },
        cache: "no-store",
      },
    );
  });

  it("hides Betty when the active organization is different", async () => {
    const response = await GET(request("another-org"));

    expect(await availability(response)).toEqual({ available: false });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });

  it("fails closed when the caller is not a member or the check fails", async () => {
    vi.mocked(backendFetch).mockRejectedValue(new Error("membership check failed"));

    const response = await GET(request());

    expect(await availability(response)).toEqual({ available: false });
  });

  it("does not return an affirmative result without a session", async () => {
    const response = await GET(request(BETTY_ORG_ID, null));

    expect(response.status).toBe(401);
    expect(await availability(response)).toEqual({ code: "NOT_AUTHENTICATED" });
    expect(vi.mocked(backendFetch)).not.toHaveBeenCalled();
  });
});
