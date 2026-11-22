/**
 * ROW-LEVEL (COO #101 hold). The named accounts, rival firms and relationship
 * commentary of the Account Vision decks live in `account-vision-singapore.rows.json`,
 * not in the message catalog. They reach the browser only when the server sets
 * BETTY_ACCOUNT_VISION_ROWS to "true". With the flag off this module returns grouped
 * counts only, and a count under five is masked as "<5".
 *
 * Import this module from server components only (the Betty module page). A client
 * component receives `AccountVisionRows` as a prop and never imports this file.
 */
import data from "./account-vision-singapore.rows.json";

export const ACCOUNT_VISION_ROWS_ENV = "BETTY_ACCOUNT_VISION_ROWS";

/** A count below this is shown as "<5" rather than as a number. */
const COUNT_FLOOR = 5;
const TIERS = ["diamond", "portfolio", "foundation", "opportunistic"] as const;

export type Lead = { lead: string; rest: string };

export type Rival = {
  account: string;
  tier: string;
  advisory?: string;
  localIt?: string;
  globalIt?: string;
  price?: string;
};

export type SingaporeRows = {
  snapshot: {
    asks: Record<"hps" | "big" | "mnc", Lead>;
    skills: Record<"hps" | "big" | "mnc", string>;
    bullets: Record<"buy" | "borrow", Lead>;
  };
  demand: {
    accounts: { name: string; ambition?: string; read: string }[];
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

export type Tally = {
  accounts: Masked;
  advisory: Masked;
  localIt: Masked;
  globalIt: Masked;
  price: Masked;
};

/** The grouped counts the flag-off view shows: by class, in total, and for the demand read. */
export type SingaporeCounts = {
  tiers: (Tally & { tier: string })[];
  total: Tally;
  demand: { accounts: Masked; withAmbition: Masked };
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

const DATA: RowsData = data;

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

/** The grouped counts behind the flag-off view: no name, and no count under five. */
export function aggregateSingapore(rows: SingaporeRows): SingaporeCounts {
  const { rivals } = rows.positioning;
  const { accounts } = rows.demand;
  return {
    tiers: TIERS.map((tier) => ({ tier, ...tally(rivals.filter((rival) => rival.tier === tier)) })),
    total: tally(rivals),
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
  if (enabled) {
    return {
      enabled,
      singapore: { mode: "rows", rows: DATA.singapore },
      graduates: DATA.graduates,
    };
  }
  return {
    enabled,
    singapore: { mode: "aggregate", counts: aggregateSingapore(DATA.singapore) },
    graduates: null,
  };
}
