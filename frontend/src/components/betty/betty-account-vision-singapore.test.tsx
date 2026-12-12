import { cleanup, render, screen, within } from "@testing-library/react";
import { fileURLToPath } from "node:url";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import {
  ACCOUNT_VISION_ROWS_ENV,
  aggregateSingapore,
  loadAccountVisionRows,
  type SingaporeRows,
  type SingaporeView,
} from "@/lib/betty/account-vision-rows";
import type { SingaporeDemand } from "@/lib/betty/account-vision-singapore-demand";
import rowsData from "@/lib/betty/account-vision-singapore.rows.json";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";
const TEST_ROWS_ENV = {
  BETTY_HELD_SINGAPORE_ROWS_FILE: fileURLToPath(
    new URL("../../lib/betty/account-vision-singapore.rows.json", import.meta.url),
  ),
};

function loadRows(env: Record<string, string | undefined>) {
  return loadAccountVisionRows({ ...TEST_ROWS_ENV, ...env });
}


const copy = messages.betty.accountVisionSingapore.snapshot;
const demand = messages.betty.accountVisionSingapore.demand;
const positioning = messages.betty.accountVisionSingapore.positioning;
const gated = messages.betty.accountVision.figures.gated;
const SNAPSHOT = "betty-account-vision-singapore-snapshot";
const DEMAND = "betty-account-vision-singapore-demand";
const POSITIONING = "betty-account-vision-singapore-positioning";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every account and rival firm the rows name, split into single names. */
function heldNames(): string[] {
  const { demand: rowDemand, positioning: rowPositioning } = rowsData.singapore;
  const firms = rowPositioning.rivals.flatMap((rival) => [
    rival.advisory,
    rival.localIt,
    rival.globalIt,
    rival.price,
  ]);
  const named = [
    ...rowDemand.accounts.map((account) => account.name),
    ...rowPositioning.rivals.map((rival) => rival.account),
    ...firms.flatMap((firm) => (firm ? firm.replace(/\s*\(.*?\)/g, "").split(/,\s*/) : [])),
  ];
  return [...new Set(named)];
}

function mentionsHeldName(text: string): string | undefined {
  return heldNames().find((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`).test(text));
}

/** The rows view, read through the loader as the page would pass it down with the flag on. */
function rowsOf(): SingaporeRows {
  const view = loadRows({ [ACCOUNT_VISION_ROWS_ENV]: "true" }).singapore;
  if (view.mode !== "rows") throw new Error("the flag-on payload must carry the rows");
  return view.rows;
}

/** The view the page passes down with the flag off. */
function offView(): SingaporeView {
  return loadRows({}).singapore;
}

const SYNTHETIC_ROWS: SingaporeRows = {
  snapshot: {
    asks: {
      hps: { lead: "Synthetic ask", rest: "Synthetic context" },
      big: { lead: "Synthetic ask", rest: "Synthetic context" },
      mnc: { lead: "Synthetic ask", rest: "Synthetic context" },
    },
    skills: {
      hps: "Synthetic skill",
      big: "Synthetic skill",
      mnc: "Synthetic skill",
    },
    bullets: {
      buy: { lead: "Synthetic option", rest: "Synthetic context" },
      borrow: { lead: "Synthetic option", rest: "Synthetic context" },
    },
  },
  demand: {
    accounts: Array.from({ length: 7 }, (_, index) => ({
      name: `Synthetic account ${index + 1}`,
      read: "Synthetic demand note",
      ...(index < 2 ? { ambition: "Synthetic plan" } : {}),
    })),
    tools: [],
  },
  positioning: {
    rivals: Array.from({ length: 7 }, (_, index) => ({
      account: `Synthetic rival ${index + 1}`,
      tier: index < 2 ? "diamond" : "portfolio",
      advisory: "Synthetic advisory",
      localIt: "Synthetic local provider",
      globalIt: "Synthetic global provider",
      ...(index < 2 ? { price: "Synthetic price" } : {}),
    })),
    cards: {
      advisory: {
        where: "Synthetic position",
        clients: "Synthetic description",
        positionStrong: "Synthetic strength",
        positionText: "Synthetic context",
        fix: "Synthetic action",
      },
      local: { where: "Synthetic position", clients: "Synthetic description" },
      global: {
        where: "Synthetic position",
        clients: "Synthetic description",
        fix: "Synthetic action",
      },
    },
  },
};

function renderView(view: SingaporeView) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVisionSingapore view={view} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe("BettyAccountVisionSingapore with the rows flag on", () => {
  const rows = rowsOf();
  const rowNames = [
    ...Object.values(demand.families.rows).map((row) => row.name),
    ...rows.demand.tools.map((row) => row.name),
    ...rows.demand.accounts.map((row) => row.name),
  ];

  it("renders the snapshot heading as an h2", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(SNAPSHOT);
    const h2 = within(section).getByRole("heading", { level: 2, name: copy.heading });
    expect(h2.textContent).toBe(copy.heading);
  });

  it.each([copy.table.clusters.hps, copy.table.clusters.big, copy.table.clusters.mnc])(
    "renders the %s cluster header",
    (cluster) => {
      renderView({ mode: "rows", rows });
      const section = screen.getByTestId(SNAPSHOT);
      expect(within(section).getAllByRole("columnheader", { name: cluster })).not.toHaveLength(0);
    },
  );

  it("renders the client asks and the bolded lead of each ask", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(SNAPSHOT);
    expect(within(section).getByText(rows.snapshot.asks.hps.lead).tagName).toBe("STRONG");
    expect(within(section).getByText(rows.snapshot.asks.mnc.lead).tagName).toBe("STRONG");
  });

  it.each([
    copy.recommendation.cards.buy.name,
    copy.recommendation.cards.build.name,
    copy.recommendation.cards.borrow.name,
    copy.recommendation.cards.rent.name,
  ])("renders the %s card name", (name) => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(SNAPSHOT);
    expect(within(section).getByRole("heading", { level: 4, name }).textContent).toBe(name);
  });

  it("renders the demand heading as an h2", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(DEMAND);
    const h2 = within(section).getByRole("heading", { level: 2, name: demand.title });
    expect(h2.textContent).toBe(demand.title);
  });

  it.each(rowNames)("renders the %s row label", (name) => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(DEMAND);
    const labels = within(section)
      .getAllByRole("rowheader")
      .map((th) => th.textContent);
    expect(labels).toEqual(expect.arrayContaining([expect.stringContaining(name)]));
  });

  it("tags the four aspirational skill families", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(DEMAND);
    expect(within(section).getAllByText(demand.families.aspirational)).toHaveLength(4);
  });

  it("keeps quantities out of the demand cells", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(DEMAND);
    const cells = within(section)
      .getAllByRole("cell")
      .map((td) => td.textContent ?? "");
    expect(cells.filter((text) => /\d/.test(text))).toEqual([]);
  });

  it("notes the gated figures in all three panels", () => {
    renderView({ mode: "rows", rows });
    expect(screen.getAllByText(gated)).toHaveLength(3);
  });

  it("renders the positioning heading as an h2", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(POSITIONING);
    const h2 = within(section).getByRole("heading", { level: 2, name: positioning.title });
    expect(h2.textContent).toBe(positioning.title);
  });

  it("renders the 14 rivals rows, with their named firms", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(POSITIONING);
    expect(within(section).getAllByRole("rowheader")).toHaveLength(14);
    expect(within(section).getByText("Synthetic account 20")).toBeTruthy();
    expect(within(section).getByText("Synthetic account 08")).toBeTruthy();
  });

  it.each([
    positioning.cards.advisory.group,
    positioning.cards.local.group,
    positioning.cards.global.group,
  ])("renders the %s card group", (group) => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(POSITIONING);
    expect(within(section).getByRole("heading", { level: 4, name: group }).textContent).toBe(group);
  });

  it.each([positioning.callouts.strongest, positioning.callouts.exposed])(
    "renders the %s callout title",
    (title) => {
      renderView({ mode: "rows", rows });
      const section = screen.getByTestId(POSITIONING);
      expect(within(section).getByRole("heading", { level: 4, name: title }).textContent).toBe(
        title,
      );
    },
  );

  it("keeps no quantity in the demand or positioning cells", () => {
    renderView({ mode: "rows", rows });
    const cells = [DEMAND, POSITIONING].flatMap((id) =>
      within(screen.getByTestId(id))
        .getAllByRole("cell")
        .map((td) => td.textContent ?? ""),
    );
    expect(cells.filter((text) => /\d/.test(text))).toEqual([]);
  });

  it("renders no raw message key", () => {
    const { container } = renderView({ mode: "rows", rows });
    expect(container.textContent).not.toContain("accountVisionSingapore");
  });
});

/** Synthetic cells for one family, in the order the table prints them. */
const DEMAND_DATA: SingaporeDemand = {
  asOf: "2000-01-02",
  families: {
    software: { open: 1234, share: 25, critical: 56, over90: 78 },
    cloud: { open: 10, share: null, critical: null, over90: null },
  },
};

function familyCells(view: SingaporeView, demandData: SingaporeDemand | null, name: string) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVisionSingapore view={view} demand={demandData} />
    </NextIntlClientProvider>,
  );
  const row = within(screen.getByTestId(DEMAND)).getByRole("rowheader", { name }).closest("tr");
  return Array.from(row?.querySelectorAll("td") ?? [], (td) => td.textContent);
}

describe.each([
  ["flag on", () => ({ mode: "rows", rows: rowsOf() }) as SingaporeView],
  ["flag off", offView],
])("the families table with %s", (_name, view) => {
  const software = demand.families.rows.software.name;
  const cloud = demand.families.rows.cloud.name;

  it("leaves every count cell blank without data", () => {
    const cells = familyCells(view(), null, software);
    expect(cells.slice(0, 6)).toEqual(["", "", "", "", "", ""]);
  });

  it("prints the published counts and leaves level and contractor blank", () => {
    const cells = familyCells(view(), DEMAND_DATA, software);
    expect(cells.slice(0, 6)).toEqual(["25%", "1,234", "", "56", "78", ""]);
  });

  it("leaves a withheld metric blank beside a published one", () => {
    const cells = familyCells(view(), DEMAND_DATA, cloud);
    expect(cells.slice(0, 6)).toEqual(["", "10", "", "", "", ""]);
  });

  it("leaves a family the table does not hold blank", () => {
    const cells = familyCells(view(), DEMAND_DATA, demand.families.rows.core.name);
    expect(cells.slice(0, 6)).toEqual(["", "", "", "", "", ""]);
  });

  it("dates the caption from the data", () => {
    familyCells(view(), DEMAND_DATA, software);
    expect(screen.getByText(/Roles are open as of January 2, 2000$/)).toBeTruthy();
    expect(within(screen.getByTestId(DEMAND)).queryByText(/17 October/)).toBeNull();
  });

  it("drops the date sentence when the table carries no date", () => {
    familyCells(view(), { asOf: null, families: {} }, software);
    expect(screen.getByText(demand.families.captionNoDate)).toBeTruthy();
    expect(screen.queryByText(/Roles are open as of/)).toBeNull();
  });
});

describe("BettyAccountVisionSingapore with the rows flag off", () => {
  it("renders no account, firm or commentary name", () => {
    const { container } = renderView(offView());
    expect(mentionsHeldName(container.textContent ?? "")).toBeUndefined();
  });

  it("holds no account or firm name in the messages bundle", () => {
    const bundle = JSON.stringify([
      messages.betty.accountVisionSingapore,
      messages.betty.accountVision.graduates,
    ]);
    expect(mentionsHeldName(bundle)).toBeUndefined();
  });

  it("shows the held note and withholds absent aggregate counts", () => {
    renderView(offView());
    expect(screen.getByText(messages.betty.accountVisionSingapore.rowsHeld)).toBeTruthy();
    const cells = Array.from(
      screen.getByTestId(POSITIONING).querySelectorAll("tbody td"),
      (cell) => cell.textContent,
    );
    expect(cells).toHaveLength(25);
    expect(cells.every((cell) => cell === positioning.rivals.aggregate.withheld)).toBe(true);
  });

  it("groups the rivals by class, then a total row", () => {
    renderView(offView());
    const section = screen.getByTestId(POSITIONING);
    const labels = within(section)
      .getAllByRole("rowheader")
      .map((th) => th.textContent);
    expect(labels).toEqual([
      positioning.rivals.classes.diamond,
      positioning.rivals.classes.portfolio,
      positioning.rivals.classes.foundation,
      positioning.rivals.classes.opportunistic,
      positioning.rivals.aggregate.total,
    ]);
  });

  it("complementarily withholds synthetic totals and masks small counts", () => {
    renderView({ mode: "aggregate", counts: aggregateSingapore(SYNTHETIC_ROWS) });
    const section = screen.getByTestId(POSITIONING);
    const totalRow = within(section)
      .getByRole("rowheader", { name: positioning.rivals.aggregate.total })
      .closest("tr");
    const cells = Array.from(totalRow?.querySelectorAll("td") ?? [], (td) => td.textContent);
    const withheld = positioning.rivals.aggregate.withheld;
    expect(cells).toEqual([withheld, withheld, withheld, withheld, "<5"]);

    const smallTierRow = within(section)
      .getByRole("rowheader", { name: positioning.rivals.classes.diamond })
      .closest("tr");
    const smallTierCells = Array.from(
      smallTierRow?.querySelectorAll("td") ?? [],
      (td) => td.textContent,
    );
    expect(smallTierCells).toEqual(["<5", "<5", "<5", "<5", "<5"]);
  });

  it("shows the demand counts in place of the named account rows", () => {
    renderView(offView());
    const section = screen.getByTestId(DEMAND);
    const aggregateValue = (label: string) => {
      const row = within(section).getByRole("rowheader", { name: label }).closest("tr");
      return Array.from(row?.querySelectorAll("td") ?? [], (cell) => cell.textContent);
    };
    expect(aggregateValue(demand.accounts.aggregate.total)).toEqual([
      positioning.rivals.aggregate.withheld,
    ]);
    expect(aggregateValue(demand.accounts.aggregate.withAmbition)).toEqual([
      positioning.rivals.aggregate.withheld,
    ]);
    expect(within(section).getByText(demand.accounts.aggregate.total)).toBeTruthy();
    expect(within(section).getByText(demand.accounts.aggregate.withAmbition)).toBeTruthy();
    expect(screen.queryByText(demand.accounts.title)).toBeNull();
    expect(screen.queryByText(demand.tools.title)).toBeNull();
  });

  it("keeps the position read and its callouts out of the view", () => {
    renderView(offView());
    expect(screen.queryByText(positioning.positionTitle)).toBeNull();
    expect(screen.queryByText(positioning.callouts.strongest)).toBeNull();
    expect(screen.queryByText(positioning.cards.advisory.group)).toBeNull();
  });

  it("keeps the snapshot and families headings and the gated note", () => {
    renderView(offView());
    const section = screen.getByTestId(SNAPSHOT);
    expect(within(section).getByRole("heading", { level: 2, name: copy.heading })).toBeTruthy();
    expect(screen.getAllByText(gated)).toHaveLength(3);
    expect(screen.getAllByText(demand.families.aspirational)).toHaveLength(4);
  });
});
