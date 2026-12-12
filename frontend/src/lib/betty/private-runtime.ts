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

type Messages = Record<string, unknown>;

/** Read and validate the private Betty namespace against the public placeholder tree. */
export function readPrivateBettyMessages(
  env: Record<string, string | undefined>,
  placeholders: Messages,
): PrivateJsonRead<Messages> {
  const catalog = tryReadBettyPrivateJson<Messages>(env, "BETTY_PRIVATE_MESSAGES_FILE");
  if (catalog.status !== "ready") return catalog;

  if (!isRecord(catalog.value)) return { status: "unavailable" };
  const privateBetty = catalog.value.betty;
  if (
    Object.keys(catalog.value).length !== 1 ||
    !isRecord(privateBetty) ||
    !hasMessageShape(placeholders.betty, privateBetty)
  ) {
    return { status: "unavailable" };
  }

  return { status: "ready", value: privateBetty };
}

function isRecord(value: unknown): value is Messages {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasMessageShape(template: unknown, candidate: unknown): boolean {
  if (template === null || typeof template !== "object")
    return candidate === null || typeof candidate === typeof template;
  if (Array.isArray(template)) {
    return (
      Array.isArray(candidate) &&
      template.length === candidate.length &&
      template.every((value, index) => hasMessageShape(value, candidate[index]))
    );
  }
  if (!isRecord(candidate)) return false;

  const expected = Object.keys(template);
  const actual = Object.keys(candidate);
  return (
    expected.length === actual.length &&
    expected.every(
      (key) => key in candidate && hasMessageShape((template as Messages)[key], candidate[key]),
    )
  );
}
