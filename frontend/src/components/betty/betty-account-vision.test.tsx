import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import { BettyAccountVision } from "./betty-account-vision";

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVision />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe("BettyAccountVision", () => {
  it("renders exactly one h1 with the module title", () => {
    renderView();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(messages.betty.accountVision.title);
  });

  it("renders no raw translation keys", () => {
    const { container } = renderView();
    expect(container.textContent).not.toContain("betty.accountVision.");
  });

  it("shows the gated figures state", () => {
    renderView();
    const gated = screen.getByTestId("betty-account-vision-gated");
    expect(gated.textContent).toContain(messages.betty.accountVision.figures.gated);
  });
});
