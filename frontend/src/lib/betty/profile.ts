import { z } from "zod";

import { isMissingBettyTable } from "./native-aggregate";
import { BettyTableError, readBettyRows } from "./tables-source";
import type { BettyLayoutItem, BettyProfileResponse } from "./types";

/**
 * The saved Executive (m1) layout, read from Tables instead of fixtures.
 *
 * Source rows are `betty_workforce.dashboard_profiles`, imported keyed by
 * `dashboard_profile_id` (see `scripts/betty/dashboard_tables.yaml`): one row
 * per actor, profile name and module, with the layout in `layout_payload`
 * (schema `dashboard-layout-v1`, the same shape betty-next's
 * `lib/betty/dashboard-profile.ts` validates).
 *
 * This does NOT replace `fetchBettyProfile()` yet: a Tables row is keyed by the
 * saved user's Betty actor identifier, and there is no mapping from the current
 * AgenticOS user to a Betty actor identifier. Until that mapping exists, calling
 * this with the wrong identifier would show someone else's layout — so the
 * caller must supply the identifier, and `fetchBettyProfile()` keeps returning
 * the default layout. See betty-docs/port-notes-a.md.
 */

export const BETTY_PROFILE_SCHEMA_VERSION = "dashboard-layout-v1";
// i18n-exempt: default stored profile name, used as a Tables filter value.
export const DEFAULT_BETTY_PROFILE_NAME = "Executive profile";

const layoutItemSchema = z.object({
  chartId: z.string().min(1),
  title: z.string(),
  description: z.string(),
  visible: z.boolean(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});

const layoutPayloadSchema = z.object({
  schemaVersion: z.literal(BETTY_PROFILE_SCHEMA_VERSION),
  actorIdentifier: z.string().min(1),
  profileName: z.string().min(1),
  moduleId: z.literal("m1"),
  layoutItems: z.array(layoutItemSchema).min(1),
});

/** A saved layout payload, or null when it is missing, unparsable or the wrong shape. */
export function parseBettyProfilePayload(
  value: unknown,
  actorIdentifier: string,
  profileName: string,
): BettyLayoutItem[] | null {
  const parsed: unknown =
    typeof value === "string"
      ? (() => {
          try {
            return JSON.parse(value) as unknown;
          } catch {
            return null;
          }
        })()
      : value;
  if (parsed === null || typeof parsed !== "object") return null;
  const checked = layoutPayloadSchema.safeParse(parsed);
  if (!checked.success) return null;
  if (
    checked.data.actorIdentifier !== actorIdentifier ||
    checked.data.profileName !== profileName
  ) {
    return null;
  }
  return checked.data.layoutItems;
}

/**
 * The saved m1 layout for one Betty actor, or null when there is none (no row,
 * the table is not imported yet, or the stored payload does not validate).
 * A null here means "use the default layout", never "show someone else's".
 */
export async function fetchBettyProfileFromTables(
  actorIdentifier: string,
  profileName: string = DEFAULT_BETTY_PROFILE_NAME,
): Promise<BettyProfileResponse | null> {
  try {
    const rows = await readBettyRows("dashboard_profiles", {
      columns: [
        "dashboard_profile_id",
        "actor_identifier",
        "profile_name",
        "module_id",
        "schema_version",
        "layout_payload",
      ],
      filters: [
        { column: "actor_identifier", op: "eq", value: actorIdentifier },
        { column: "profile_name", op: "eq", value: profileName },
        { column: "module_id", op: "eq", value: "m1" },
        { column: "schema_version", op: "eq", value: BETTY_PROFILE_SCHEMA_VERSION },
      ],
      limit: 10,
    });
    const row = rows[0];
    if (!row) return null;
    const layoutItems = parseBettyProfilePayload(row.layout_payload, actorIdentifier, profileName);
    if (layoutItems === null) return null;
    return {
      profile: {
        schemaVersion: BETTY_PROFILE_SCHEMA_VERSION,
        actorIdentifier,
        profileName,
        moduleId: "m1",
        layoutItems,
      },
      storageStatus: "saved",
      chartDefinitions: [],
    };
  } catch (error) {
    if (isMissingBettyTable(error)) return null;
    if (error instanceof BettyTableError && /has no column/.test(error.message)) {
      return null;
    }
    throw error;
  }
}
