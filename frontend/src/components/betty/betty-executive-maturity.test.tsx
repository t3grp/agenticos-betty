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
  expect(
    screen.getByRole("heading", { name: "executive.ai.maturity.countryUnavailableTitle" }),
  ).toBeInTheDocument();
  expect(screen.getByText("executive.ai.maturity.countryUnavailableBody")).toBeInTheDocument();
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
  expect(
    screen.getByRole("heading", { name: "executive.ai.maturity.unavailableTitle" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders the posture cards and the dimension table from the aggregate", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(
    screen.getByRole("heading", { name: "executive.ai.maturity.title" }),
  ).toBeInTheDocument();
  expect(screen.getByText("executive.ai.maturity.level")).toBeInTheDocument();
  expect(screen.getAllByText("executive.ai.maturity.atLevel")).toHaveLength(2);
  const table = screen.getByRole("table");
  expect(
    within(table).getByRole("rowheader", { name: /executive.ai.rubric.literacy.name/ }),
  ).toBeInTheDocument();
  expect(within(table).getByText(/L4 · executive.ai.levels.advanced/)).toBeInTheDocument();
  expect(within(table).getByText("executive.ai.trends.up")).toBeInTheDocument();
  // The column heading and the one flagged dimension share the label.
  expect(within(table).getAllByText("executive.ai.maturity.priorityGap")).toHaveLength(2);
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
  expect(screen.getByText("executive.ai.maturity.literacy")).toBeInTheDocument();
});

it("shows a dimension with no recorded trend as unknown, not as steady", () => {
  const base = executiveAiFixtureData();
  if (!base.maturity) throw new Error("fixture has maturity");
  const dimensions = base.maturity.dimensions.map((row) => ({ ...row, trend: null }));
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: { ...base, maturity: { ...base.maturity, dimensions } },
  });
  render(<BettyExecutiveMaturity country="SG" />);
  const table = screen.getByRole("table");
  expect(within(table).getAllByText("executive.ai.trendUnknown")).toHaveLength(dimensions.length);
  expect(within(table).queryByText("→ Steady")).not.toBeInTheDocument();
});

it("shows a missing bar, percentage or programme value as unavailable, not as zero", () => {
  const base = executiveAiFixtureData();
  if (!base.insights) throw new Error("fixture has insights");
  const [column] = base.insights.columns;
  if (!column) throw new Error("fixture has an insights column");
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: {
      ...base,
      insights: {
        ...base.insights,
        columns: [{ ...column, bars: [{ label: "Verified", text: "62%", value: null }] }],
        dumbbell: [{ name: "Beginner", label: "Beginner share", pct: null, note: "" }],
        literacy: [{ label: "AI basics", value: null }],
      },
    },
  });
  render(<BettyExecutiveMaturity country="SG" />);
  const unavailable = screen.getAllByText(/executive\.ai\.valueUnavailable/, { selector: "span" });
  expect(unavailable).toHaveLength(3);
  expect(screen.queryByText("0%")).not.toBeInTheDocument();
});

it("says some figures are estimates only when the aggregate marks them", () => {
  const base = executiveAiFixtureData();
  hook.mockReturnValue({ isPending: false, isError: false, data: base });
  const { unmount } = render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.queryByText("executive.ai.estimateNote")).not.toBeInTheDocument();
  unmount();
  hook.mockReturnValue({ isPending: false, isError: false, data: { ...base, isEstimate: true } });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByText("executive.ai.estimateNote")).toBeInTheDocument();
});

it("names no held organisation in the maturity copy, for Singapore or another country", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  const { unmount } = render(<BettyExecutiveMaturity country="SG" />);
  expect(document.body.textContent).not.toContain("Accenture");
  unmount();
  render(<BettyExecutiveMaturity country="TH" />);
  expect(document.body.textContent).not.toContain("Accenture");
});
