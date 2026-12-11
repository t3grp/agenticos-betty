import { NextRequest, NextResponse } from "next/server";

import { platformProxy } from "@/lib/platform-proxy";
import { ACCESS_TOKEN_COOKIE } from "@/lib/session-cookie";
import { bffRefusal } from "@/lib/server-api";

const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;
const proxy = platformProxy();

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

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PAYLOAD_BYTES) {
          await reader.cancel().catch(() => undefined);
          return payloadTooLarge();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  // platformProxy handles the session token and organization header. Drop the
  // caller's length because the bounded body may have arrived chunked.
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return proxy.POST(
    new NextRequest(request.url, { method: "POST", headers, body }),
  );
}
