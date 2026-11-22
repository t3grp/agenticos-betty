import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { BettyInsightsToBeTested } from "./betty-insights-to-be-tested";

const copy = messages.betty.insightsToBeTested;

const panelHeadings: Array<[string, string]> = [
  ["findings", copy.findings.title],
  ["open", copy.open.title],
  ["usage", copy.usage.label],
];

const rowLabels = Object.values(copy.findings.rows).map((row) => row.short);

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyInsightsToBeTested />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BettyInsightsToBeTested", () => {
  it("renders exactly one h1 with the title and its accent", () => {
    renderView();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(`${copy.title} ${copy.titleAccent}`);
  });

  it("renders no raw translation keys", () => {
    const { container } = renderView();
    expect(container.textContent).not.toContain("betty.insightsToBeTested.");
  });

  it.each(panelHeadings)("renders the %s panel heading", (_panel, heading) => {
    renderView();
    expect(screen.getByRole("heading", { level: 2, name: heading }).textContent).toBe(heading);
  });

  it.each(rowLabels)("labels the finding %s", (label) => {
    renderView();
    expect(screen.getByText(label).textContent).toBe(label);
  });

  it("states that the figures are withheld, once", () => {
    renderView();
    expect(screen.getAllByText(copy.figures.gated)).toHaveLength(1);
  });

  it("makes no request for data", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderView();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
