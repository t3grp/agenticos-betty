import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  ABOUT_CHALLENGES,
  ABOUT_JOINED_VIEWS,
  ABOUT_PROBLEM,
  HOW_BETTY_WORKS_LINKS,
  NARRATIVE_STEPS,
} from "@/lib/betty/architecture";

import { BettyArchitecture } from "./betty-architecture";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

it("renders the hero, transcribed from the source About Betty page", () => {
  render(<BettyArchitecture />);
  expect(
    screen.getByRole("heading", { level: 1, name: /AI workforce futurist/ }),
  ).toBeInTheDocument();
  expect(screen.getByText(/Build the workforce your ambition needs/)).toBeInTheDocument();
  expect(
    screen.getByText(/Betty shows what your workforce needs today/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Betty is not a dashboard/)).toBeInTheDocument();
});

it("links the tour at the Executive page until the data-flow port lands", () => {
  render(<BettyArchitecture />);
  expect(screen.getByRole("link", { name: "Take the guided tour" })).toHaveAttribute(
    "href",
    HOW_BETTY_WORKS_LINKS.tour,
  );
  expect(screen.getByRole("link", { name: "Explore the 3D model" })).toHaveAttribute(
    "href",
    HOW_BETTY_WORKS_LINKS.model,
  );
});

it("renders the three challenge statements, the joined views and the problem", () => {
  render(<BettyArchitecture />);
  for (const item of ABOUT_CHALLENGES) {
    expect(screen.getByRole("heading", { level: 3, name: item.title })).toBeInTheDocument();
  }
  for (const item of ABOUT_JOINED_VIEWS) {
    expect(screen.getByRole("heading", { level: 3, name: item.label })).toBeInTheDocument();
  }
  expect(screen.getByText("Outside")).toBeInTheDocument();
  expect(screen.getByText("+ Inside")).toBeInTheDocument();
  expect(screen.getByText("= Betty")).toBeInTheDocument();
  for (const item of ABOUT_PROBLEM) {
    expect(screen.getByRole("heading", { level: 3, name: item.title })).toBeInTheDocument();
  }
});

it("renders the five narrative steps as a table, in source order", () => {
  render(<BettyArchitecture />);
  const table = screen.getByRole("table");
  const rows = within(table).getAllByRole("row");
  expect(rows).toHaveLength(NARRATIVE_STEPS.length + 1);
  for (const step of NARRATIVE_STEPS) {
    expect(within(table).getByText(step.title)).toBeInTheDocument();
    expect(within(table).getByText(step.description)).toBeInTheDocument();
  }
  expect(screen.getByText(/Every insight carries a visible/)).toBeInTheDocument();
  expect(screen.getByText("Let there be change.")).toBeInTheDocument();
});
