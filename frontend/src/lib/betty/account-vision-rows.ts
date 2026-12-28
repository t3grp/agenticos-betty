/**
 * ROW-LEVEL (COO #101 hold). The named accounts, rival firms and relationship
 * commentary of the Account Vision decks live in the private `BETTY_PRIVATE_SINGAPORE_ROWS_FILE`
 * runtime source, not in the message catalog or a frontend bundle. They reach the browser only
 * when the server sets BETTY_ACCOUNT_VISION_ROWS to "true". With the flag off this module
 * derives a masked aggregate from the private source. If the private file is unavailable or
 * malformed, no rows are returned and aggregate values stay withheld.
 *
 * Import this module from server components only (the Betty module page). A client
 * component receives `AccountVisionRows` as a prop and never imports this file.
 */
import { tryReadBettyPrivateJson } from "./private-runtime";

export const ACCOUNT_VISION_ROWS_ENV = "BETTY_ACCOUNT_VISION_ROWS";

/** A count below this is shown as "<5" rather than as a number. */
const COUNT_FLOOR = 5;
const TIERS = ["diamond", "portfolio", "foundation", "opportunistic"] as const;

export type Lead = { lead: string; rest: string };

export type Rival = {
  account: string;
  tier: string;
  advisory?: string | null;
  localIt?: string | null;
  globalIt?: string | null;
  price?: string | null;
};

export type SingaporeRows = {
  snapshot: {
    asks: Record<"hps" | "big" | "mnc", Lead>;
    skills: Record<"hps" | "big" | "mnc", string>;
    bullets: Record<"buy" | "borrow", Lead>;
  };
  demand: {
    accounts: { name: string; ambition?: string | null; read: string }[];
    tools: { name: string; framework: string }[];
  };
  positioning: {
    rivals: Rival[];
    cards: {
      advisory: {
        where: string;
        clients: string;
        positionStrong: string;
        positionText: string;
        fix: string;
      };
      local: { where: string; clients: string };
      global: { where: string; clients: string; fix: string };
    };
  };
};

export type Masked = number | "<5";

/** A tally cell: a count, "<5", or null for a total withheld because one of its parts is masked. */
export type TallyCell = Masked | null;

export type Tally = {
  accounts: TallyCell;
  advisory: TallyCell;
  localIt: TallyCell;
  globalIt: TallyCell;
  price: TallyCell;
};

/** The grouped counts the flag-off view shows: by class, in total, and for the demand read. */
export type SingaporeCounts = {
  tiers: (Tally & { tier: string })[];
  total: Tally;
  demand: { accounts: TallyCell; withAmbition: TallyCell };
};

export type SingaporeView =
  { mode: "rows"; rows: SingaporeRows } | { mode: "aggregate"; counts: SingaporeCounts };

export type AccountVisionRows = {
  enabled: boolean;
  singapore: SingaporeView;
  graduates: { subtitle: string; source: string } | null;
};

type RowsData = {
  singapore: SingaporeRows;
  graduates: { subtitle: string; source: string };
};

const PRIVATE_SINGAPORE_ROWS_ENV = "BETTY_PRIVATE_SINGAPORE_ROWS_FILE";

function emptySingaporeCounts(): SingaporeCounts {
  const emptyTally: Tally = {
    accounts: null,
    advisory: null,
    localIt: null,
    globalIt: null,
    price: null,
  };
  return {
    tiers: TIERS.map((tier) => ({ tier, ...emptyTally })),
    total: { ...emptyTally },
    demand: { accounts: null, withAmbition: null },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasTextFields(value: unknown, fields: string[]): boolean {
  return isRecord(value) && fields.every((field) => typeof value[field] === "string");
}

function hasOptionalTextFields(value: unknown, fields: string[]): boolean {
  return (
    isRecord(value) &&
    fields.every((field) => {
      const cell = value[field];
      return cell === undefined || cell === null || typeof cell === "string";
    })
  );
}

function isRowsData(value: unknown): value is RowsData {
  if (!isRecord(value) || !isRecord(value.singapore) || !isRecord(value.graduates)) return false;
  const rows = value.singapore;
  if (!hasTextFields(value.graduates, ["subtitle", "source"])) return false;
  if (!isRecord(rows.snapshot) || !isRecord(rows.snapshot.asks) || !isRecord(rows.snapshot.skills))
    return false;
  if (!isRecord(rows.snapshot.bullets) || !isRecord(rows.demand) || !isRecord(rows.positioning))
    return false;
  if (!isRecord(rows.positioning.cards)) return false;
  const cards = rows.positioning.cards;
  if (
    !hasTextFields(rows.snapshot.asks.hps, ["lead", "rest"]) ||
    !hasTextFields(rows.snapshot.asks.big, ["lead", "rest"]) ||
    !hasTextFields(rows.snapshot.asks.mnc, ["lead", "rest"]) ||
    ![rows.snapshot.skills.hps, rows.snapshot.skills.big, rows.snapshot.skills.mnc].every(
      (item) => typeof item === "string",
    ) ||
    !hasTextFields(rows.snapshot.bullets.buy, ["lead", "rest"]) ||
    !hasTextFields(rows.snapshot.bullets.borrow, ["lead", "rest"])
  )
    return false;
  if (
    !Array.isArray(rows.demand.accounts) ||
    !rows.demand.accounts.every(
      (account) =>
        hasTextFields(account, ["name", "read"]) &&
        hasOptionalTextFields(account, ["ambition"]),
    ) ||
    !Array.isArray(rows.demand.tools) ||
    !rows.demand.tools.every((tool) => hasTextFields(tool, ["name", "framework"])) ||
    !Array.isArray(rows.positioning.rivals) ||
    !rows.positioning.rivals.every(
      (rival) =>
        hasTextFields(rival, ["account", "tier"]) &&
        hasOptionalTextFields(rival, ["advisory", "localIt", "globalIt", "price"]),
    )
  )
    return false;
  return (
    hasTextFields(cards.advisory, ["where", "clients", "positionStrong", "positionText", "fix"]) &&
    hasTextFields(cards.local, ["where", "clients"]) &&
    hasTextFields(cards.global, ["where", "clients", "fix"])
  );
}

function mask(count: number): Masked {
  return count < COUNT_FLOOR ? "<5" : count;
}

function tally(rivals: readonly Rival[]): Tally {
  return {
    accounts: mask(rivals.length),
    advisory: mask(rivals.filter((rival) => rival.advisory).length),
    localIt: mask(rivals.filter((rival) => rival.localIt).length),
    globalIt: mask(rivals.filter((rival) => rival.globalIt).length),
    price: mask(rivals.filter((rival) => rival.price).length),
  };
}

const COLUMNS: (keyof Tally)[] = ["accounts", "advisory", "localIt", "globalIt", "price"];

/**
 * Complementary suppression: a total with a masked part is withheld too, so the masked part
 * cannot be worked out by subtracting the shown parts from the total. A total under five
 * already reads "<5", so it keeps that.
 */
function withholdTotals(tiers: readonly Tally[], total: Tally): Tally {
  const shown: Tally = { ...total };
  for (const column of COLUMNS) {
    const maskedPart = tiers.some((tier) => tier[column] === "<5");
    if (maskedPart && shown[column] !== "<5") shown[column] = null;
  }
  return shown;
}

/**
 * The grouped counts behind the flag-off view: no name, no count under five, and no total
 * that a masked part would give away.
 */
export function aggregateSingapore(rows: SingaporeRows): SingaporeCounts {
  const { rivals } = rows.positioning;
  const { accounts } = rows.demand;
  const tiers = TIERS.map((tier) => ({
    tier,
    ...tally(rivals.filter((rival) => rival.tier === tier)),
  }));
  return {
    tiers,
    total: withholdTotals(tiers, tally(rivals)),
    demand: {
      accounts: mask(accounts.length),
      withAmbition: mask(accounts.filter((account) => account.ambition).length),
    },
  };
}

/**
 * The Account Vision payload for one request. Call it from a server component.
 * With the flag off the result holds no name: the Singapore view is the aggregate
 * and `graduates` is null.
 */
export function loadAccountVisionRows(
  env: Record<string, string | undefined> = process.env,
): AccountVisionRows {
  const enabled = env[ACCOUNT_VISION_ROWS_ENV] === "true";
  const data = tryReadBettyPrivateJson<RowsData>(env, PRIVATE_SINGAPORE_ROWS_ENV);
  if (data.status !== "ready" || !isRowsData(data.value))
    return {
      enabled,
      singapore: { mode: "aggregate", counts: emptySingaporeCounts() },
      graduates: null,
    };

  if (!enabled)
    return {
      enabled,
      singapore: { mode: "aggregate", counts: aggregateSingapore(data.value.singapore) },
      graduates: null,
    };

  return {
    enabled,
    singapore: { mode: "rows", rows: data.value.singapore },
    graduates: data.value.graduates,
  };
}
