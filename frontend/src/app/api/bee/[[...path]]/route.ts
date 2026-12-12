import { NextRequest, NextResponse } from "next/server";

import { platformProxy } from "@/lib/platform-proxy";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";
import { bffRefusal } from "@/lib/server-api";

const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;
const proxy = platformProxy({ streamRequest: true });

function payloadTooLarge(): NextResponse {
  return new NextResponse(null, {
    status: 413,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!request.cookies.get(ACCESS_TOKEN_COOKIE)?.value) {
    return bffRefusal("NOT_AUTHENTICATED", 401);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PAYLOAD_BYTES) {
    return payloadTooLarge();
  }

  let size = 0;
  let exceededLimit = false;
  const body = request.body
    ? request.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > MAX_PAYLOAD_BYTES) {
              exceededLimit = true;
              controller.error(new Error("BEE request body exceeds 8 MiB")); // i18n-exempt: internal stream error, never rendered.
              return;
            }
            controller.enqueue(chunk);
          },
        }),
      )
    : null;

  // platformProxy handles the session token and organization header while
  // streaming the bounded body without buffering a second copy.
  const headers = new Headers(request.headers);
  const streamedRequest: ConstructorParameters<typeof NextRequest>[1] & { duplex: "half" } = {
    method: "POST",
    headers,
    body,
    duplex: "half",
  };
  try {
    return await proxy.POST(new NextRequest(request.url, streamedRequest));
  } catch (error) {
    if (exceededLimit) return payloadTooLarge();
    throw error;
  }
}
