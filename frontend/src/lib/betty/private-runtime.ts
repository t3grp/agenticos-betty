/** Runtime-only Betty sources. Private file contents must stay on the server. */
import "server-only";

import { readFileSync } from "node:fs";

export type PrivateJsonRead<T> =
  | { status: "ready"; value: T }
  | { status: "missing" }
  | { status: "unavailable" };

export function readBettyPrivateJson<T>(
  env: Record<string, string | undefined>,
  envName: string,
): T {
  const source = env[envName]?.trim();
  if (!source) throw new Error(`${envName} is required for Betty runtime data`);

  try {
    return JSON.parse(readFileSync(source, "utf8")) as T;
  } catch {
    throw new Error("Betty private runtime data is unavailable or malformed");
  }
}

/** Read a private JSON file without returning its path or parser/filesystem error. */
export function tryReadBettyPrivateJson<T>(
  env: Record<string, string | undefined>,
  envName: string,
): PrivateJsonRead<T> {
  const source = env[envName]?.trim();
  if (!source) return { status: "missing" };

  try {
    return { status: "ready", value: JSON.parse(readFileSync(source, "utf8")) as T };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return { status: "missing" };
    return { status: "unavailable" };
  }
}
