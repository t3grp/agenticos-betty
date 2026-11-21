import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";

import { BettyExecutiveMaturity } from "./betty-executive-maturity";

const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-executive-ai", () => ({ useBettyExecutiveAi: hook }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

beforeEach(() => {
  hook.mockReset();
});

it("says maturity data is not available for a country other than Singapore", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="TH" />);
  expect(screen.getByRole("heading", { name: /Not available/ })).toBeInTheDocument();
  expect(screen.getByText(/Not available for this scope yet/)).toBeInTheDocument();
});

it("shows the loading state while the reference data is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("status").textContent).toBe("loading");
});

it("shows an alert when the reference data cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("alert").textContent).toBe("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("heading", { name: /Not available/ })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders the posture cards and the dimension table from the aggregate", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(
    screen.getByRole("heading", { name: /AI maturity: talent and culture/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("Level 3")).toBeInTheDocument();
  expect(screen.getByText("1 at L4")).toBeInTheDocument();
  expect(screen.getByText("1 at L2")).toBeInTheDocument();
  const table = screen.getByRole("table");
  expect(within(table).getByRole("rowheader", { name: /AI literacy/ })).toBeInTheDocument();
  expect(within(table).getByText("L4 · Advanced")).toBeInTheDocument();
  expect(within(table).getByText("↑ Improving")).toBeInTheDocument();
  // The column heading and the one flagged dimension share the label.
  expect(within(table).getAllByText("Priority gap")).toHaveLength(2);
});

it("renders the AI-insights columns, headlines and dumbbell steps as lists", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("heading", { name: "AI literacy" })).toBeInTheDocument();
  expect(screen.getByText("62%")).toBeInTheDocument();
  expect(screen.getByText("Most people can name the tools")).toBeInTheDocument();
  expect(screen.getByText("Training reach is wide")).toBeInTheDocument();
  expect(screen.getByText("Depth is thin at the top")).toBeInTheDocument();
  expect(screen.getByText(/Beginner — Beginner share/)).toBeInTheDocument();
  expect(screen.getByText(/Literacy: AI basics/)).toBeInTheDocument();
});
