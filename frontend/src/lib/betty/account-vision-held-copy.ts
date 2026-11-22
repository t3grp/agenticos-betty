/**
 * ROW-LEVEL (COO #101 hold). Sentences in the Betty copy that name a held account, rival
 * firm or advisory, IT or vendor organisation live in `account-vision-held-copy.rows.json`,
 * keyed by their message key, not in the message catalog. The catalog keeps a neutral
 * sentence under the same key. The real text reaches the browser only when the server sets
 * BETTY_ACCOUNT_VISION_ROWS to "true", the flag that holds the Account Vision rows.
 *
 * Import this module from server components (the Betty pages) only. A client or shared
 * component receives `HeldCopy` as a prop and imports the type alone; eslint enforces it.
 */
import { ACCOUNT_VISION_ROWS_ENV } from "./account-vision-rows";
import rows from "./account-vision-singapore.rows.json";
import data from "./account-vision-held-copy.rows.json";

/** Message key to the real sentence that replaces the catalog's neutral one. Plain text. */
export type HeldCopy = Readonly<Record<string, string>>;

type HeldCopyData = {
  /** Organisation names that appear in the held sentences and are not account or rival rows. */
  names: string[];
  copy: HeldCopy;
};

const DATA: HeldCopyData = data;

/**
 * The held sentences for one request, or null when the flag is off. Call it from a server
 * component, per request: it reads `process.env` each time.
 */
export function loadHeldCopy(
  env: Record<string, string | undefined> = process.env,
): HeldCopy | null {
  return env[ACCOUNT_VISION_ROWS_ENV] === "true" ? DATA.copy : null;
}

/** The real sentence for a message key, or the catalog's neutral one when it is held back. */
export function heldOr(held: HeldCopy | null, key: string, neutral: string): string {
  return held?.[key] ?? neutral;
}

/** Every account and organisation name the rows hold, one name each. For tests that watch the bundle. */
export function heldNames(): string[] {
  const { demand, positioning } = rows.singapore;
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
    ...DATA.names,
  ];
  return [...new Set(named)];
}

/** A case-insensitive whole-word matcher for one name. Letters and digits on either side break the match. */
export function wholeWord(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

/** The key paths of the held sentences, for tests. */
export function heldKeys(): string[] {
  return Object.keys(DATA.copy);
}
