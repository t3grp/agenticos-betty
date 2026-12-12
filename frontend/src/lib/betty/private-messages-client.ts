type Messages = Record<string, unknown>;

function isRecord(value: unknown): value is Messages {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Fetch the namespace from the server-authorized, uncached endpoint. */
export async function fetchPrivateBettyMessages(): Promise<Messages | null> {
  try {
    const response = await fetch("/api/betty/private-messages", { cache: "no-store" });
    if (!response.ok || response.status === 204) return null;

    const body: unknown = await response.json();
    return isRecord(body) && isRecord(body.betty) ? body.betty : null;
  } catch {
    return null;
  }
}
