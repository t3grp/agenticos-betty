import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import messages from "../../../messages/en.json";
import {
  MONTHLY_PERSPECTIVE_EDITION,
  type MonthlyPerspectiveNode,
} from "@/lib/betty/monthly-perspective-edition";

import { BettyMonthlyPerspective, parseInlineStyle } from "./betty-monthly-perspective";

const copy = messages.betty.monthlyPerspective;
const classes = { edition: "edition-root" };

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
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll('h1[data-tour="betty-monthly-perspective"]')).toHaveLength(1);
  });

  it("renders every section the tree holds", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.querySelectorAll("section")).toHaveLength(
      countSections(MONTHLY_PERSPECTIVE_EDITION),
    );
  });

  it("resolves every copy key and maps the root class", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.innerHTML).not.toContain("betty.monthlyPerspective.");
    expect(container.firstElementChild).toHaveClass("edition-root");
  });

  it("states that the figures are withheld, once", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.textContent?.split(copy.figures.gated)).toHaveLength(2);
  });

  it("leaves every table cell without a bare number", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    const cells = [...container.querySelectorAll("td")].map((cell) => cell.textContent?.trim());
    expect(cells.filter((text) => /^\d+$/.test(text ?? ""))).toEqual([]);
  });

  it("renders no skill-priority dot rating", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.querySelectorAll('[aria-label$=" of 4"], i')).toHaveLength(0);
  });

  it("drops class tokens the module does not define", () => {
    const { container } = render(<BettyMonthlyPerspective classes={classes} />);
    expect(container.querySelectorAll('[class=""]')).toHaveLength(0);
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
