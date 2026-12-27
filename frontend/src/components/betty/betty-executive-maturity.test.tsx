import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";

import { BettyExecutiveMaturity, BettyMaturityHero } from "./betty-executive-maturity";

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
  expect(screen.getByText("executive.ai.maturity.countryUnavailableTitle")).toBeInTheDocument();
  expect(screen.getByText("executive.ai.maturity.countryUnavailableBody")).toBeInTheDocument();
});

it("shows the loading state while the reference data is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("status")).toHaveAccessibleName("loading");
});

it("shows an alert when the reference data cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByRole("alert")).toHaveTextContent("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByText("executive.ai.maturity.unavailableTitle")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders the posture cards, the level radar and a card for each dimension", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByText("maturity.level")).toBeInTheDocument();
  expect(screen.getAllByText("maturity.atLevel")).toHaveLength(2);
  const radar = screen.getByRole("group", { name: "executive.ai.maturity.currentLevel" });
  expect(within(radar).getByText("executive.ai.rubric.literacy.name: 4")).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(3);
  const fluency = screen.getByRole("button", { name: /rubric.fluency.name/ });
  expect(fluency).toHaveTextContent("trends.flat · maturity.confidence · maturity.priorityGap");
});

it("lists the headlines and the dumbbell shares, and says the written insight is not available", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(screen.getByText("Training reach is wide")).toBeInTheDocument();
  expect(screen.getByText("Depth is thin at the top")).toBeInTheDocument();
  const row = screen.getByText("Beginner · Share of AI-skilled people").closest("li")!;
  expect(row).toHaveTextContent("74%");
  expect(screen.getByText("valueUnavailable")).toBeInTheDocument();
});

it("opens a dimension with its metrics and programmes, and goes back to all of them", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  fireEvent.click(screen.getByRole("button", { name: /rubric.literacy.name/ }));
  expect(screen.getByRole("heading", { name: "rubric.literacy.name" })).toBeInTheDocument();
  expect(screen.getByText("62%")).toBeInTheDocument();
  expect(screen.getByText("AI basics").closest("li")).toHaveTextContent("12,000");
  expect(screen.getByText("levels.advanced").closest("li")).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByRole("button", { name: "maturity.back" }));
  expect(screen.getByRole("button", { name: /rubric.literacy.name/ })).toBeInTheDocument();
});

it("moves the focus into an opened dimension and back to the card it came from", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  expect(document.body).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: /rubric.fluency.name/ }));
  expect(screen.getByRole("button", { name: "maturity.back" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "maturity.back" }));
  expect(screen.getByRole("button", { name: /rubric.fluency.name/ })).toHaveFocus();
});

it("says a dimension with no evidence rows is planned", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveMaturity country="SG" />);
  fireEvent.click(screen.getByRole("button", { name: /rubric.adoption.name/ }));
  expect(screen.getByText("maturity.planned")).toBeInTheDocument();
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
  expect(screen.getAllByText(/trendUnknown/)).toHaveLength(dimensions.length);
  expect(screen.queryByText(/trends.flat/)).not.toBeInTheDocument();
});

it("shows a missing share, bar or programme value as unavailable, not as zero", () => {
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
  const text = (label: string) => screen.getByText(label).closest("li");
  expect(text("Beginner · Beginner share")).toHaveTextContent("valueUnavailable");
  fireEvent.click(screen.getByRole("button", { name: /rubric.literacy.name/ }));
  expect(text("Verified")).toHaveTextContent("valueUnavailable");
  expect(text("AI basics")).toHaveTextContent("valueUnavailable");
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
  const page = (country: "SG" | "TH") => (
    <>
      <BettyMaturityHero country={country} />
      <BettyExecutiveMaturity country={country} />
    </>
  );
  const { unmount } = render(page("SG"));
  expect(document.body.textContent).not.toContain("Accenture");
  unmount();
  render(page("TH"));
  expect(document.body.textContent).not.toContain("Accenture");
});
