import { NextRequest } from "next/server";

import { bettyOrgId, canReadBettyData } from "@/lib/betty-access";
import { bffJson, bffRefusal } from "@/lib/server-api";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

/**
 * Return only whether this signed-in caller can open Betty from Apps.
 *
 * The active organization header is a browser selection. The same server-side
 * data-access check used by `/betty` decides whether the card is shown. Neither
 * the configured ID nor the check result's details leave this route.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) return bffRefusal("NOT_AUTHENTICATED", 401);

  const orgId = bettyOrgId();
  if (!orgId || request.headers.get("X-Organization-Id") !== orgId) {
    return bffJson({ available: false });
  }

  try {
    const access = await canReadBettyData(accessToken, orgId);
    if (access === "unauthenticated") return bffRefusal("NOT_AUTHENTICATED", 401);
    if (typeof access === "object") {
      // i18n-exempt: a server-only diagnostic with no caller or organisation identifiers.
      console.error("Betty availability check failed", access);
      return bffJson({ available: false });
    }
    return bffJson({ available: access === "yes" });
  } catch {
    // i18n-exempt: a server-only diagnostic with no caller or organisation identifiers.
    console.error("Betty availability check failed", { failure: "unexpected" });
    return bffJson({ available: false });
  }
}
