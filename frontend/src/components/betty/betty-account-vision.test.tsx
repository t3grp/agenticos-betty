import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { BettyAccountVision } from "./betty-account-vision";

const copy = messages.betty.accountVision;

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVision />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BettyAccountVision", () => {
  it("renders exactly one h1 with the module title", () => {
    renderView();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(copy.title);
  });

  it("renders no raw translation keys", () => {
    const { container } = renderView();
    expect(container.textContent).not.toContain("betty.accountVision.");
  });

  it("shows the gated figures state", () => {
    renderView();
    const gated = screen.getByTestId("betty-account-vision-gated");
    expect(gated.textContent).toContain(copy.figures.gated);
  });

  it.each(["snapshot", "levers", "scarcity", "coverage", "graduates"])(
    "keeps the figures of the %s panel gated",
    (panel) => {
      renderView();
      const section = screen.getByTestId(`betty-account-vision-${panel}`);
      expect(section.textContent).toContain(copy.figures.gated);
    },
  );

  it("renders the levers column labels", () => {
    renderView();
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      copy.levers.lever,
      copy.levers.plan,
      copy.levers.demand,
      copy.levers.move,
    ]);
  });

  it("renders the coverage band legend", () => {
    renderView();
    const panel = screen.getByTestId("betty-account-vision-coverage");
    expect(panel.textContent).toContain(copy.coverage.bands.label);
    expect(
      within(panel)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      copy.coverage.bands.from70,
      copy.coverage.bands.from55,
      copy.coverage.bands.from40,
      copy.coverage.bands.from25,
      copy.coverage.bands.below25,
    ]);
  });

  it("does not fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderView();
    expect(fetchSpy).toHaveBeenCalledTimes(0);
  });
});
