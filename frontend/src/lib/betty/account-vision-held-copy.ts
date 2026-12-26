/**
 * ROW-LEVEL (COO #101 hold). Sentences in Betty copy that name a held account, rival firm,
 * advisory, IT or vendor organisation are read from the private `BETTY_PRIVATE_MESSAGES_FILE`
 * runtime source, keyed by message key. The catalog keeps synthetic placeholders. The real
 * text reaches the browser only when the server sets `BETTY_ACCOUNT_VISION_ROWS` to "true".
 *
 * Import this module from server components (the Betty pages) only. A client or shared
 * component receives `HeldCopy` as a prop and imports the type alone; eslint enforces it.
 */
import { ACCOUNT_VISION_ROWS_ENV } from "./account-vision-rows";
import type { SingaporeRows } from "./account-vision-rows";
import { readBettyPrivateJson, tryReadBettyPrivateJson } from "./private-runtime";

const PRIVATE_MESSAGES_ENV = "BETTY_PRIVATE_MESSAGES_FILE";
const HELD_SINGAPORE_ENV = "BETTY_PRIVATE_SINGAPORE_ROWS_FILE";

/** Message key to the real sentence that replaces the catalog's neutral one. Plain text. */
export type HeldCopy = Readonly<Record<string, string>>;

type HeldCopyData = {
  /** Organisation names that appear in the held sentences and are not account or rival rows. */
  names: string[];
  copy: HeldCopy;
};

/**
 * The held sentences for one request, or null when the flag is off. Call it from a server
 * component, per request: it reads `process.env` each time.
 */
export function loadHeldCopy(
  env: Record<string, string | undefined> = process.env,
): HeldCopy | null {
  if (env[ACCOUNT_VISION_ROWS_ENV] !== "true") return null;
  const result = tryReadBettyPrivateJson<HeldCopyData>(env, PRIVATE_MESSAGES_ENV);
  if (result.status !== "ready" || !isHeldCopyData(result.value)) return null;
  return result.value.copy;
}

function isHeldCopyData(value: unknown): value is HeldCopyData {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const copy = (value as Record<string, unknown>).copy;
  const names = (value as Record<string, unknown>).names;
  return (
    Array.isArray(names) &&
    names.length > 0 &&
    names.every((name) => typeof name === "string") &&
    copy !== null &&
    typeof copy === "object" &&
    !Array.isArray(copy) &&
    Object.values(copy).every((sentence) => typeof sentence === "string")
  );
}

/** The real sentence for a message key, or the catalog's neutral one when it is held back. */
export function heldOr(held: HeldCopy | null, key: string, neutral: string): string {
  return held?.[key] ?? neutral;
}

/** Every account and organisation name the rows hold, one name each. For tests that watch the bundle. */
export function heldNames(env: Record<string, string | undefined> = process.env): string[] {
  const { demand, positioning } = readBettyPrivateJson<{ singapore: SingaporeRows }>(
    env,
    HELD_SINGAPORE_ENV,
  ).singapore;
  const roles = positioning.rivals.flatMap((rival) => [
    rival.advisory,
    rival.localIt,
    rival.globalIt,
    rival.price,
  ]);
  const named = [
    ...demand.accounts.flatMap((account) => account.name.split(/,\s*/)),
    ...positioning.rivals.map((rival) => rival.account),
    ...roles.flatMap((role) => (role ? role.replace(/\s*\(.*?\)/g, "").split(/,\s*/) : [])),
    ...readBettyPrivateJson<HeldCopyData>(env, PRIVATE_MESSAGES_ENV).names,
  ];
  const normalized = named.map((name) => name.trim().replace(/\s+/g, " ")).filter(Boolean);
  return [...new Set(normalized)];
}

/** A case-insensitive whole-word matcher for one name. Letters and digits on either side break the match. */
export function wholeWord(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

/** The key paths of the held sentences, for tests. */
export function heldKeys(env: Record<string, string | undefined> = process.env): string[] {
  return Object.keys(readBettyPrivateJson<HeldCopyData>(env, PRIVATE_MESSAGES_ENV).copy);
}
