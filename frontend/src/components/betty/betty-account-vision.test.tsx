import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { BettyAccountVision } from "./betty-account-vision";

const copy = messages.betty.accountVision;

const panelHeadings: Array<[string, string]> = [
  ["snapshot", copy.snapshot.title],
  ["levers", copy.levers.title],
  ["scarcity", copy.scarcity.title],
  ["coverage", copy.coverage.heading],
  ["graduates", copy.graduates.title],
];

const rowLabels: Array<[string, string[]]> = [
  ["snapshot", Object.values(copy.snapshot.rows)],
  ["levers", Object.values(copy.levers.names)],
  ["scarcity", [...Object.values(copy.levers.names), ...Object.values(copy.scarcity.skills)]],
  ["coverage", Object.values(copy.coverage.rows)],
  ["graduates", Object.values(copy.graduates.rows)],
];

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

  it.each(panelHeadings)("renders the %s panel heading as an h2", (panel, heading) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    const h2 = within(section).getByRole("heading", { level: 2, name: heading });
    expect(h2.textContent).toBe(heading);
  });

  it.each(rowLabels)("renders the %s row labels", (panel, labels) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    for (const label of labels) {
      expect(within(section).getByText(label).textContent).toBe(label);
    }
  });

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
    const legend = within(panel).getByText(copy.coverage.bands.from70).closest("ul");
    const items = Array.from(legend?.querySelectorAll("li") ?? [], (item) => item.textContent);
    expect(items).toEqual([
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
