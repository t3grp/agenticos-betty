import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";

import { BettyArchitecture } from "./betty-architecture";

const copy = messages.betty.architecture;

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyArchitecture />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("BettyArchitecture", () => {
  it("makes the hero the only h1 and tags it for the tour", () => {
    const { container } = renderPage();
    const headings = container.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe("The AI workforce futurist");
    expect(headings[0]?.getAttribute("data-tour")).toBe("betty-architecture");
  });

  it.each([copy.challenges.heading, copy.joined.heading, copy.problem.heading, copy.built.heading])(
    "renders %s as a level-2 section heading",
    (heading) => {
      renderPage();
      expect(screen.getByRole("heading", { level: 2, name: heading }).textContent).toBe(heading);
    },
  );

  it("links to the guided tour and the 3D model", () => {
    renderPage();
    expect(screen.getByRole("link", { name: copy.takeTour })).toHaveAttribute(
      "href",
      "/apps/betty/data-flow?view=guided",
    );
    expect(screen.getByRole("link", { name: copy.exploreModel })).toHaveAttribute(
      "href",
      "/apps/betty/data-flow?view=three",
    );
  });

  it("renders no raw message key on the page", () => {
    renderPage();
    expect(document.body.textContent).not.toContain("betty.architecture.");
  });
});
