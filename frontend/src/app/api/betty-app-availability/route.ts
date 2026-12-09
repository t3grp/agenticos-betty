import { NextRequest } from "next/server";

import { bettyOrgId } from "@/lib/betty-access";
import { bffJson, bffRefusal, BackendApiError, backendFetch } from "@/lib/server-api";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";

/**
 * Return only whether this signed-in caller can open Betty from Apps.
 *
 * The active organization header is a browser selection, so the backend also
 * confirms membership in the configured Betty organization before the card is
 * shown. Neither the configured ID nor the organization response leaves this
 * server route.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) return bffRefusal("NOT_AUTHENTICATED", 401);

  const orgId = bettyOrgId();
  if (!orgId || request.headers.get("X-Organization-Id") !== orgId) {
    return bffJson({ available: false });
  }

  try {
    const organization = await backendFetch<{ id?: string }>(
      `/api/v1/orgs/${encodeURIComponent(orgId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    return bffJson({ available: organization?.id === orgId });
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 401) {
      return bffRefusal("NOT_AUTHENTICATED", 401);
    }
    return bffJson({ available: false });
  }
}
