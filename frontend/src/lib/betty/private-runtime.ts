/**
 * Runtime-only Betty sources. This module imports Node's filesystem API so it cannot
 * enter a browser bundle. Callers must run the Betty access check before reading files.
 */
import { readFileSync } from "node:fs";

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
