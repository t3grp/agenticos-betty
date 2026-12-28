import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import { heldNames, loadHeldCopy, wholeWord } from "@/lib/betty/account-vision-held-copy";
import { SYNTHETIC_PRIVATE_COPY_ENV } from "./fixtures/private-copy.synthetic";
import {
  MONTHLY_PERSPECTIVE_EDITION,
  type MonthlyPerspectiveNode,
} from "@/lib/betty/monthly-perspective-edition";

import { BettyMonthlyPerspective, parseInlineStyle } from "./betty-monthly-perspective";

const copy = messages.betty.monthlyPerspective;
const classes = { edition: "edition-root" };

afterEach(cleanup);

function countSections(node: MonthlyPerspectiveNode): number {
  const own = node.tag === "section" ? 1 : 0;
  const inside = (node.children ?? []).reduce(
    (sum, child) => sum + ("tag" in child ? countSections(child) : 0),
    0,
  );
  return own + inside;
}

describe("BettyMonthlyPerspective", () => {
  it("renders one h1 that carries the tour anchor", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll('h1[data-tour="betty-monthly-perspective"]')).toHaveLength(1);
  });

  it("renders every section the tree holds", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.querySelectorAll("section")).toHaveLength(
      countSections(MONTHLY_PERSPECTIVE_EDITION),
    );
  });

  it("resolves every copy key and maps the root class", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.innerHTML).not.toContain("betty.monthlyPerspective.");
    expect(container.firstElementChild).toHaveClass("edition-root");
  });

  it("states that the figures are withheld, once", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.textContent?.split(copy.figures.gated)).toHaveLength(2);
  });

  it("leaves every table cell without a bare number", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    const cells = [...container.querySelectorAll("td")].map((cell) => cell.textContent?.trim());
    expect(cells.filter((text) => /^\d+$/.test(text ?? ""))).toEqual([]);
  });

  it("renders no skill-priority dot rating", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.querySelectorAll('[aria-label$=" of 4"], i')).toHaveLength(0);
  });

  it("drops class tokens the module does not define", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    expect(container.querySelectorAll('[class=""]')).toHaveLength(0);
  });
});

describe("BettyMonthlyPerspective held copy", () => {
  const held = loadHeldCopy(SYNTHETIC_PRIVATE_COPY_ENV);
  const heldTexts = Object.values(held ?? {});

  it("shows the neutral catalog sentence for every held key while the flag is off", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />);
    for (const text of heldTexts) expect(container.textContent).not.toContain(text);
    for (const name of heldNames(SYNTHETIC_PRIVATE_COPY_ENV))
      expect(container.textContent).not.toMatch(wholeWord(name));
  });

  it("shows the real sentence for every monthly perspective key once the flag is on", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} heldCopy={held} />);
    const monthly = Object.entries(held ?? {}).filter(([key]) =>
      key.startsWith("betty.monthlyPerspective."),
    );
    expect(monthly.length).toBeGreaterThan(0);
    for (const [, text] of monthly) expect(container.textContent).toContain(text);
  });

  it("keeps the layout the same whether the flag is on or off", () => {
    const off = render(<BettyMonthlyPerspective classes={classes} heldCopy={null} />).container;
    const offTags = [...off.querySelectorAll("*")].map((el) => el.tagName).join();
    cleanup();
    const on = render(<BettyMonthlyPerspective classes={classes} heldCopy={held} />).container;
    expect([...on.querySelectorAll("*")].map((el) => el.tagName).join()).toBe(offTags);
  });
});

describe("parseInlineStyle", () => {
  it("camel-cases names, keeps custom properties, splits on the first colon and skips empty segments", () => {
    expect(
      parseInlineStyle(
        "font-size:15px;--brand-ink: #123;background:url(https://example.test/a.png):0 0;",
      ),
    ).toEqual({
      fontSize: "15px",
      "--brand-ink": "#123",
      background: "url(https://example.test/a.png):0 0",
    });
  });
});
