import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { EARLY_INSIGHTS } from "@/lib/betty/early-insights";

import { BettyInsights } from "./betty-insights";

it("renders the ten findings, with the validation chip and the as-of dates", () => {
  render(<BettyInsights />);
  expect(
    screen.getByRole("heading", { level: 1, name: /Ten findings worth testing/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("To be tested")).toBeInTheDocument();
  expect(
    screen.getByText(/The targets need a bigger, deeper bench/),
  ).toBeInTheDocument();
  const findings = EARLY_INSIGHTS.findings.rows;
  expect(findings).toHaveLength(10);
  for (const row of findings) {
    const item = document.getElementById(row.id);
    expect(item).not.toBeNull();
    expect(within(item as HTMLElement).getByText(row.lead)).toBeInTheDocument();
    if (row.asOf) expect(within(item as HTMLElement).getByText(row.asOf)).toBeInTheDocument();
    for (const line of row.metric) {
      expect(within(item as HTMLElement).getByText(line)).toBeInTheDocument();
    }
  }
});

it("links every finding from the contents nav", () => {
  render(<BettyInsights />);
  const nav = screen.getByRole("navigation", { name: "Findings" });
  const links = within(nav).getAllByRole("link");
  expect(links).toHaveLength(10);
  expect(links.map((link) => link.getAttribute("href"))).toEqual(
    EARLY_INSIGHTS.findings.rows.map((row) => `#${row.id}`),
  );
});

it("renders the headline stats and the four open questions", () => {
  render(<BettyInsights />);
  for (const stat of EARLY_INSIGHTS.stats) {
    expect(screen.getByText(stat.value)).toBeInTheDocument();
    expect(screen.getByText(stat.label)).toBeInTheDocument();
  }
  expect(screen.getByText("Open")).toBeInTheDocument();
  for (const item of EARLY_INSIGHTS.open.cards) {
    expect(screen.getByRole("heading", { level: 3, name: item.title })).toBeInTheDocument();
  }
  expect(screen.getByText("“Confirm it, correct it, or kill it.”")).toBeInTheDocument();
  for (const line of EARLY_INSIGHTS.footer) {
    expect(screen.getByText(line)).toBeInTheDocument();
  }
});
