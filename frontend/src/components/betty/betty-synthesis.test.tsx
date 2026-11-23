import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { GATED_ISSUE_URL, type AggregateRow } from "@/lib/betty/native-aggregate";
import {
  buildSynthesisData,
  SYNTHESIS_ALL_COUNTRY_PANELS,
  SYNTHESIS_PANELS,
  SYNTHESIS_SEA_CARD_PANELS,
} from "@/lib/betty/synthesis";

import { BettySynthesis } from "./betty-synthesis";

const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-synthesis", () => ({ useBettySynthesis: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const rows: AggregateRow[] = [
  { country: "SG", slice: "headcount", key: "employees", withheld: false, values: { count: 6 } },
  { country: "SG", slice: "headcountMix", key: "Manager", withheld: false, values: { count: 5 } },
];

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReset();
});

it("holds the view when the sector filter is set, since the synthesis is all-sector", () => {
  state.scope = "country=SG&sector=hps";
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  expect(screen.getByRole("status").textContent).toBe("scopeUnavailable");
});

it("shows the loading state while the aggregate is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettySynthesis />);
  expect(screen.getByRole("status").textContent).toBe("loading");
});

it("shows an alert when the aggregate cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettySynthesis />);
  expect(screen.getByRole("alert").textContent).toBe("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate table is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettySynthesis />);
  expect(screen.getByRole("status").textContent).toBe("unavailable");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("labels the source status and governance panels as all countries", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  for (const name of [/^panels\.chapter\.sourceStatus/, /^panels\.chapter\.governance/]) {
    const heading = screen.getByRole("heading", { name });
    expect(within(heading).getByText("scope.allCountries")).toBeTruthy();
  }
  const mix = screen.getByRole("heading", { name: "panels.chapter.headcountMix" });
  expect(within(mix).queryByText("scope.allCountries")).toBeNull();
});

it("labels only the evidence coverage panel as including the SEA-wide cards", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  const evidence = screen.getByRole("heading", { name: /^panels\.chapter\.evidenceCoverage/ });
  expect(within(evidence).getByText("scope.includesSeaCards")).toBeTruthy();
  expect(screen.getAllByText("scope.includesSeaCards")).toHaveLength(1);
});

it("renders every source panel in order, with held views linked to #100", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  const allCountries: readonly string[] = SYNTHESIS_ALL_COUNTRY_PANELS;
  const seaCards: readonly string[] = SYNTHESIS_SEA_CARD_PANELS;
  const headings = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
  expect(headings).toEqual(
    SYNTHESIS_PANELS.map((panel) => {
      const allLabel = allCountries.includes(panel.id) ? "scope.allCountries" : "";
      const seaLabel = seaCards.includes(panel.id) ? "scope.includesSeaCards" : "";
      return `panels.${panel.id}${allLabel}${seaLabel}`;
    }),
  );
  const links = screen.getAllByRole("link", { name: "gated.link" });
  expect(links).toHaveLength(5);
  expect(links[0]?.getAttribute("href")).toBe(GATED_ISSUE_URL);
});

it("shows the included workforce and the headcount mix from the aggregate", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  const mix = screen.getByRole("table", { name: "panels.chapter.headcountMix" });
  expect(within(mix).getByRole("rowheader", { name: "Manager" })).toBeTruthy();
  expect(within(mix).getByText("5")).toBeTruthy();
  const workforce = screen
    .getByRole("heading", { name: "panels.hero.includedWorkforce" })
    .closest("article");
  expect(within(workforce as HTMLElement).getByText("6")).toBeTruthy();
});

it("renders the country select, with the current country marked", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  const countryLinks = screen
    .getAllByRole("link")
    .filter((link) => link.getAttribute("href")?.startsWith("?country="));
  expect(countryLinks).toHaveLength(4);
  expect(countryLinks[0]?.getAttribute("href")).toBe("?country=SG&sector=all");
  expect(countryLinks[0]?.getAttribute("aria-current")).toBe("page");
  expect(countryLinks[1]?.getAttribute("aria-current")).toBeNull();
});

it("renders the chapter nav and the five fundamentals from the aggregate", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildSynthesisData(rows, "SG") });
  render(<BettySynthesis />);
  const nav = screen.getByRole("navigation", { name: "Report chapters" });
  expect(nav.querySelectorAll("a")).toHaveLength(9);
  expect(nav.querySelector("a")?.getAttribute("href")).toBe(
    "#betty-synthesis-hero.includedWorkforce",
  );
  expect(screen.getByText("Headcount mix")).toBeInTheDocument();
  expect(screen.getByText("Manager 5")).toBeInTheDocument();
  // Both pending fundamentals carry the source's own pending label.
  expect(screen.getAllByText("Coverage review")).toHaveLength(2);
  expect(
    screen.getByText("Capability evidence is limited in the current report scope"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/market update rows/)).not.toBeInTheDocument();
  expect(
    screen.getByText("External market signals are limited in the current report scope"),
  ).toBeInTheDocument();
});
