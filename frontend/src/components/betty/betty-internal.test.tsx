import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  buildInternalData,
  INTERNAL_ALL_COUNTRY_PANELS,
  INTERNAL_PANELS,
} from "@/lib/betty/internal";
import { GATED_ISSUE_URL, type AggregateRow } from "@/lib/betty/native-aggregate";

import { BettyInternal } from "./betty-internal";

const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-internal", () => ({ useBettyInternal: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const rows: AggregateRow[] = [
  {
    country: "SG",
    slice: "cards",
    key: "approved",
    withheld: false,
    values: { label: "Approved insight cards", count: 8 },
  },
];

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReset();
});

it("holds the view when the sector filter is set", () => {
  state.scope = "country=SG&sector=mnc";
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  expect(screen.getByRole("status").textContent).toBe("scopeUnavailable");
});

it("reads nothing for a country the source controls do not cover", () => {
  state.scope = "country=TH&sector=all";
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyInternal />);
  expect(hook).toHaveBeenCalledWith(false);
  expect(screen.getByRole("status").textContent).toBe("unsupported");
});

it("shows the loading state while the aggregate is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyInternal />);
  expect(hook).toHaveBeenCalledWith(true);
  expect(screen.getByRole("status").textContent).toBe("loading");
});

it("shows an alert when the aggregate cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettyInternal />);
  expect(screen.getByRole("alert").textContent).toBe("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate table is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyInternal />);
  expect(screen.getByRole("status").textContent).toBe("unavailable");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders every source panel in order, and an aggregate table where one exists", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  const allCountries: readonly string[] = INTERNAL_ALL_COUNTRY_PANELS;
  const headings = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
  expect(headings).toEqual(
    INTERNAL_PANELS.map(
      (panel) =>
        `panels.${panel.id}${allCountries.includes(panel.id) ? "scope.allCountries" : ""}`,
    ),
  );
  const cards = screen.getByRole("table", { name: "panels.cards.summary" });
  expect(within(cards).getByRole("rowheader", { name: "Approved insight cards" })).toBeTruthy();
  expect(within(cards).getByText("8")).toBeTruthy();
});

it("links the gated row-level panels to #100", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  const links = screen.getAllByRole("link", { name: "gated.link" });
  expect(links).toHaveLength(3);
  expect(links.every((link) => link.getAttribute("href") === GATED_ISSUE_URL)).toBe(true);
  for (const id of ["cards.rows", "evidence.links", "requirements.skills"]) {
    const panel = screen.getByRole("heading", { name: `panels.${id}` }).closest("article");
    expect(within(panel as HTMLElement).getByRole("link", { name: "gated.link" })).toBeTruthy();
  }
});

it("labels the data quality panel as all countries", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: buildInternalData(rows) });
  render(<BettyInternal />);
  const quality = screen.getByRole("heading", { name: /^panels\.quality\.byFamily/ });
  expect(within(quality).getByText("scope.allCountries")).toBeTruthy();
});
