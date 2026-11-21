import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";

const copy = messages.betty.accountVisionSingapore.snapshot;
const demand = messages.betty.accountVisionSingapore.demand;
const positioning = messages.betty.accountVisionSingapore.positioning;
const gated = messages.betty.accountVision.figures.gated;
const SNAPSHOT = "betty-account-vision-singapore-snapshot";
const DEMAND = "betty-account-vision-singapore-demand";
const POSITIONING = "betty-account-vision-singapore-positioning";

/** Every row label the demand tables render: families, then tools, then accounts. */
const rowNames = [
  ...Object.values(demand.families.rows),
  ...Object.values(demand.tools.rows),
  ...Object.values(demand.accounts.rows),
].map((row) => row.name);

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVisionSingapore />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe("BettyAccountVisionSingapore", () => {
  it("renders the snapshot heading as an h2", () => {
    renderView();
    const section = screen.getByTestId(SNAPSHOT);
    const h2 = within(section).getByRole("heading", { level: 2, name: copy.heading });
    expect(h2.textContent).toBe(copy.heading);
  });

  it.each([copy.table.clusters.hps, copy.table.clusters.big, copy.table.clusters.mnc])(
    "renders the %s cluster header",
    (cluster) => {
      renderView();
      const section = screen.getByTestId(SNAPSHOT);
      expect(within(section).getAllByRole("columnheader", { name: cluster })).not.toHaveLength(0);
    },
  );

  it.each([
    copy.recommendation.cards.buy.name,
    copy.recommendation.cards.build.name,
    copy.recommendation.cards.borrow.name,
    copy.recommendation.cards.rent.name,
  ])("renders the %s card name", (name) => {
    renderView();
    const section = screen.getByTestId(SNAPSHOT);
    expect(within(section).getByRole("heading", { level: 4, name }).textContent).toBe(name);
  });

  it("renders the demand heading as an h2", () => {
    renderView();
    const section = screen.getByTestId(DEMAND);
    const h2 = within(section).getByRole("heading", { level: 2, name: demand.title });
    expect(h2.textContent).toBe(demand.title);
  });

  it.each(rowNames)("renders the %s row label", (name) => {
    renderView();
    const section = screen.getByTestId(DEMAND);
    const labels = within(section)
      .getAllByRole("rowheader")
      .map((th) => th.textContent);
    expect(labels).toEqual(expect.arrayContaining([expect.stringContaining(name)]));
  });

  it("tags the four aspirational skill families", () => {
    renderView();
    const section = screen.getByTestId(DEMAND);
    expect(within(section).getAllByText(demand.families.aspirational)).toHaveLength(4);
  });

  it("keeps quantities out of the demand cells", () => {
    renderView();
    const section = screen.getByTestId(DEMAND);
    const cells = within(section)
      .getAllByRole("cell")
      .map((td) => td.textContent ?? "");
    expect(cells.filter((text) => /\d/.test(text))).toEqual([]);
  });

  it("notes the gated figures in all three panels", () => {
    renderView();
    expect(screen.getAllByText(gated)).toHaveLength(3);
  });

  it("renders the positioning heading as an h2", () => {
    renderView();
    const section = screen.getByTestId(POSITIONING);
    const h2 = within(section).getByRole("heading", { level: 2, name: positioning.title });
    expect(h2.textContent).toBe(positioning.title);
  });

  it("renders the 14 rivals rows", () => {
    renderView();
    const section = screen.getByTestId(POSITIONING);
    expect(within(section).getAllByRole("rowheader")).toHaveLength(14);
  });

  it.each([
    positioning.cards.advisory.group,
    positioning.cards.local.group,
    positioning.cards.global.group,
  ])("renders the %s card group", (group) => {
    renderView();
    const section = screen.getByTestId(POSITIONING);
    expect(within(section).getByRole("heading", { level: 4, name: group }).textContent).toBe(group);
  });

  it.each([positioning.callouts.strongest, positioning.callouts.exposed])(
    "renders the %s callout title",
    (title) => {
      renderView();
      const section = screen.getByTestId(POSITIONING);
      expect(within(section).getByRole("heading", { level: 4, name: title }).textContent).toBe(
        title,
      );
    },
  );

  it("keeps no quantity in the demand or positioning cells", () => {
    renderView();
    const cells = [DEMAND, POSITIONING].flatMap((id) =>
      within(screen.getByTestId(id))
        .getAllByRole("cell")
        .map((td) => td.textContent ?? ""),
    );
    expect(cells.filter((text) => /\d/.test(text))).toEqual([]);
  });

  it("renders no raw message key", () => {
    const { container } = renderView();
    expect(container.textContent).not.toContain("accountVisionSingapore");
  });
});
