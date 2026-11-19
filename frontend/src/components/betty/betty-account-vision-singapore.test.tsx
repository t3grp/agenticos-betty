import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";

const copy = messages.betty.accountVisionSingapore.snapshot;
const TESTID = "betty-account-vision-singapore-snapshot";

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
    const section = screen.getByTestId(TESTID);
    const h2 = within(section).getByRole("heading", { level: 2, name: copy.heading });
    expect(h2.textContent).toBe(copy.heading);
  });

  it.each([copy.table.clusters.hps, copy.table.clusters.big, copy.table.clusters.mnc])(
    "renders the %s cluster header",
    (cluster) => {
      renderView();
      const section = screen.getByTestId(TESTID);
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
    const section = screen.getByTestId(TESTID);
    expect(within(section).getByRole("heading", { level: 4, name }).textContent).toBe(name);
  });
});
