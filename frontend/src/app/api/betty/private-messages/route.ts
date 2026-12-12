import { getMessages } from "next-intl/server";

import { requireBetty } from "@/lib/betty-access";
import { readPrivateBettyMessages } from "@/lib/betty/private-runtime";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
};

/** Return private Betty copy only after the server confirms the caller can read its data. */
export async function GET(): Promise<Response> {
  const access = await requireBetty();
  if (access !== "granted") {
    const status = access === "signed-out" || access === "session-expired" ? 401 : 403;
    return new Response(null, { status, headers: PRIVATE_HEADERS });
  }

  const placeholders = (await getMessages()) as Record<string, unknown>;
  const result = readPrivateBettyMessages(process.env, placeholders);
  if (result.status === "missing") {
    // i18n-exempt: server-only diagnostic; never include a path or file content.
    console.error("Betty private message source is missing");
  }
  if (result.status !== "ready")
    return new Response(null, { status: 204, headers: PRIVATE_HEADERS });

  return Response.json({ betty: result.value }, { headers: PRIVATE_HEADERS });
}
