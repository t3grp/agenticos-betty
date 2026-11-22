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
import rowsData from "@/lib/betty/account-vision-singapore.rows.json";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";

const copy = messages.betty.accountVisionSingapore.snapshot;
const demand = messages.betty.accountVisionSingapore.demand;
const positioning = messages.betty.accountVisionSingapore.positioning;
const gated = messages.betty.accountVision.figures.gated;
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
    expect(within(section).getByText("Singapore Power")).toBeTruthy();
    expect(within(section).getByText("Deloitte, McKinsey, BCG")).toBeTruthy();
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

  it("shows the held note and the masked counts", () => {
    renderView(offView());
    expect(screen.getByText(messages.betty.accountVisionSingapore.rowsHeld)).toBeTruthy();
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
    expect(within(section).getAllByText("<5")).toHaveLength(2);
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
