import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import {
  type HeldCopy,
  heldNames,
  loadHeldCopy,
  wholeWord,
} from "@/lib/betty/account-vision-held-copy";
import { SYNTHETIC_PRIVATE_COPY_ENV } from "./fixtures/private-copy.synthetic";
import { BettyInsightsToBeTested } from "./betty-insights-to-be-tested";

const copy = messages.betty.insightsToBeTested;

const panelHeadings: Array<[string, string]> = [
  ["findings", copy.findings.title],
  ["open", copy.open.title],
  ["usage", copy.usage.label],
];

const rowLabels = Object.values(copy.findings.rows).map((row) => row.short);

const held = loadHeldCopy(SYNTHETIC_PRIVATE_COPY_ENV);
const ROWS = "betty.insightsToBeTested.findings.rows";
const CARDS = "betty.insightsToBeTested.open.cards";

function renderView(heldCopy: HeldCopy | null = null) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyInsightsToBeTested heldCopy={heldCopy} />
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

  it.each(rowLabels)("links to the finding %s", (label) => {
    const { container } = renderView();
    const target = screen.getByRole("link", { name: new RegExp(label) }).getAttribute("href")!;
    const row = Object.values(copy.findings.rows).find((entry) => entry.short === label)!;
    expect(container.querySelector(target)).toHaveTextContent(row.lead);
  });

  it("states that the figures are withheld, once", () => {
    renderView();
    expect(screen.getAllByText(copy.figures.gated)).toHaveLength(1);
  });

  it("shows the neutral finding text and no held name while the flag is off", () => {
    const { container } = renderView(null);
    expect(container.textContent).toContain(copy.findings.rows.f4.text);
    expect(container.textContent).toContain(copy.findings.rows.f7.text);
    expect(container.textContent).toContain(copy.open.cards.c2.title);
    for (const name of heldNames(SYNTHETIC_PRIVATE_COPY_ENV))
      expect(container.textContent).not.toMatch(wholeWord(name));
  });

  it("shows the real finding text once the flag is on", () => {
    const { container } = renderView(held);
    expect(container.textContent).toContain(held?.[`${ROWS}.f4.text`]);
    expect(container.textContent).toContain(held?.[`${ROWS}.f7.text`]);
    expect(container.textContent).toContain(held?.[`${CARDS}.c2.title`]);
    expect(container.textContent).not.toContain(copy.open.cards.c2.title);
    expect(container.textContent).not.toContain(copy.findings.rows.f4.text);
  });

  it("makes no request for data", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderView();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
