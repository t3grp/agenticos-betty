import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import {
  ACCOUNT_VISION_ROWS_ENV,
  loadAccountVisionRows,
  type SingaporeRows,
  type SingaporeView,
} from "@/lib/betty/account-vision-rows";
import type { SingaporeDemand } from "@/lib/betty/account-vision-singapore-demand";
import rowsData from "@/lib/betty/account-vision-singapore.rows.json";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";

const copy = messages.betty.accountVisionSingapore.snapshot;
const demand = messages.betty.accountVisionSingapore.demand;
const positioning = messages.betty.accountVisionSingapore.positioning;
const SNAPSHOT = "betty-account-vision-singapore-snapshot";
const DEMAND = "betty-account-vision-singapore-demand";
const POSITIONING = "betty-account-vision-singapore-positioning";

/** Organisation names the Singapore copy used to carry, held with the rows. */
const COPY_ORGS = [
  "ST Telemedia",
  "NTUC",
  "DBS",
  "NETS",
  "ASM",
  "Grab",
  "Power",
  "Accenture",
  "Palantir",
  "Snowflake",
  "Databricks",
  "Azure",
  "AWS",
  "Salesforce",
  "Pega",
  "ServiceNow",
  "Oracle",
  "Copilot",
  "Sunline",
  "Temus",
];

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
  return [...new Set([...named, ...COPY_ORGS])];
}

function mentionsHeldName(text: string): string | undefined {
  return heldNames().find((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`).test(text));
}

/** The rows view, read through the loader as the page would pass it down with the flag on. */
function rowsOf(): SingaporeRows {
  const view = loadAccountVisionRows({ [ACCOUNT_VISION_ROWS_ENV]: "true" }).singapore;
  if (view.mode !== "rows") throw new Error("the flag-on payload must carry the rows");
  return view.rows;
}

/** The view the page passes down with the flag off. */
function offView(): SingaporeView {
  return loadAccountVisionRows({}).singapore;
}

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
    expect(h2.textContent).toContain(copy.heading);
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
    const table = screen.getByRole("table", { name: copy.table.title });
    expect(within(table).getByText(rows.snapshot.asks.hps.lead).tagName).toBe("STRONG");
    expect(within(table).getByText(rows.snapshot.asks.mnc.lead).tagName).toBe("STRONG");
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
    expect(h2.textContent).toContain(demand.title);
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
    const table = within(section).getByRole("table", { name: demand.families.title });
    expect(within(table).getAllByText(demand.families.aspirational)).toHaveLength(4);
  });

  it("keeps quantities out of the demand cells", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(DEMAND);
    const cells = within(section)
      .getAllByRole("cell")
      .map((td) => td.textContent ?? "");
    expect(cells.filter((text) => /\d/.test(text))).toEqual([]);
  });

  it("reads coverage with clusters down and capabilities across", () => {
    renderView({ mode: "rows", rows });
    const table = screen.getByRole("table", { name: copy.coverage.heading });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .slice(1)
        .map((th) => th.textContent),
    ).toEqual(Object.values(copy.coverage.rows));
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((th) => th.textContent),
    ).toEqual(Object.values(copy.table.clusters));
  });

  it("renders the positioning heading as an h2", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(POSITIONING);
    const h2 = within(section).getByRole("heading", { level: 2, name: positioning.title });
    expect(h2.textContent).toContain(positioning.title);
  });

  it("renders the 14 rivals rows, with their named firms", () => {
    renderView({ mode: "rows", rows });
    const section = screen.getByTestId(POSITIONING);
    expect(within(section).getAllByRole("rowheader")).toHaveLength(14);
    const [first] = rows.positioning.rivals;
    const cells = within(section).getByRole("rowheader", { name: first!.account }).closest("tr");
    expect(cells?.textContent).toContain(first!.advisory ?? first!.globalIt);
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

/** What a cell without a published value reads: a dash, and its meaning for a screen reader. */
const DASH = "—Not available";

describe.each([
  ["flag on", () => ({ mode: "rows", rows: rowsOf() }) as SingaporeView],
  ["flag off", offView],
])("the families table with %s", (_name, view) => {
  const software = demand.families.rows.software.name;
  const cloud = demand.families.rows.cloud.name;

  it("shows a dash in every count cell without data", () => {
    const cells = familyCells(view(), null, software);
    expect(cells.slice(0, 6)).toEqual([DASH, DASH, DASH, DASH, DASH, DASH]);
  });

  it("prints the published counts and a dash for level and contractor", () => {
    const cells = familyCells(view(), DEMAND_DATA, software);
    expect(cells.slice(0, 6)).toEqual(["25%", "1,234", DASH, "56", "78", DASH]);
  });

  it("shows a dash for a withheld metric beside a published one", () => {
    const cells = familyCells(view(), DEMAND_DATA, cloud);
    expect(cells.slice(0, 6)).toEqual([DASH, "10", DASH, DASH, DASH, DASH]);
  });

  it("shows dashes for a family the table does not hold", () => {
    const cells = familyCells(view(), DEMAND_DATA, demand.families.rows.core.name);
    expect(cells.slice(0, 6)).toEqual([DASH, DASH, DASH, DASH, DASH, DASH]);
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

  it("shows the masked counts", () => {
    renderView(offView());
    expect(screen.getAllByText("<5").length).toBeGreaterThan(0);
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

  it("withholds the total of each column with a masked part, and masks a small total", () => {
    renderView(offView());
    const totalRow = within(screen.getByTestId(POSITIONING))
      .getByRole("rowheader", { name: positioning.rivals.aggregate.total })
      .closest("tr");
    const cells = Array.from(totalRow?.querySelectorAll("td") ?? [], (td) => td.textContent);
    const withheld = positioning.rivals.aggregate.withheld;
    expect(cells).toEqual([withheld, withheld, withheld, withheld, "<5"]);
  });

  it("shows the demand counts in place of the named account rows", () => {
    renderView(offView());
    const section = screen.getByTestId(DEMAND);
    const table = within(section).getByRole("table", { name: demand.accounts.aggregate.title });
    expect(within(table).getAllByRole("cell", { name: "<5" })).toHaveLength(2);
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((th) => th.textContent),
    ).toEqual([demand.accounts.aggregate.total, demand.accounts.aggregate.withAmbition]);
    expect(screen.queryByText(demand.accounts.title)).toBeNull();
    expect(screen.queryByText(demand.tools.title)).toBeNull();
  });

  it("keeps the position read and its callouts out of the view", () => {
    renderView(offView());
    expect(screen.queryByText(positioning.positionTitle)).toBeNull();
    expect(screen.queryByText(positioning.callouts.strongest)).toBeNull();
    expect(screen.queryByText(positioning.cards.advisory.group)).toBeNull();
  });

  it("keeps the snapshot and families headings", () => {
    renderView(offView());
    const section = screen.getByTestId(SNAPSHOT);
    expect(within(section).getByRole("heading", { level: 2, name: copy.heading })).toBeTruthy();
    expect(screen.getByRole("table", { name: demand.families.title })).toBeTruthy();
  });
});
