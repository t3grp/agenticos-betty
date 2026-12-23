import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";

import { BettyExecutiveAiFirst } from "./betty-executive-ai-first";

const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-executive-ai", () => ({ useBettyExecutiveAi: hook }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

beforeEach(() => {
  hook.mockReset();
});

it("shows the loading state while the reference data is pending", () => {
  hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByRole("status")).toHaveAccessibleName("loading");
});

it("shows an alert when the reference data cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByRole("alert")).toHaveTextContent("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByText("executive.ai.first.unavailableTitle")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders the questions with counts, the regional chip and the gap filter", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByRole("heading", { name: "executive.ai.first.title" })).toBeInTheDocument();
  expect(screen.getByText("executive.ai.first.scope")).toBeInTheDocument();
  expect(screen.getByText("2")).toBeInTheDocument();
  expect(screen.getByText("1")).toBeInTheDocument();
  expect(screen.getByText("60%")).toBeInTheDocument();
  expect(screen.getByText("Do people understand AI, or just use it?")).toBeInTheDocument();
  expect(screen.getByText("Can people do the hard AI work?")).toBeInTheDocument();
  expect(screen.getByText("first.dataGap")).toBeInTheDocument();
  expect(screen.getAllByText("first.confidence")).toHaveLength(2);
  expect(screen.getAllByText("first.sourceBoth")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "executive.ai.first.dataGaps" }));
  const list = screen.getByRole("list", { name: "executive.ai.first.questions" });
  expect(within(list).queryByText("Do people understand AI, or just use it?")).toBeNull();
  expect(within(list).getByText("Can people do the hard AI work?")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "executive.ai.first.filterAll" }));
  expect(screen.getByText("Do people understand AI, or just use it?")).toBeInTheDocument();
});

it("labels a question with no recorded source as unknown, not as external data", () => {
  const base = executiveAiFixtureData();
  if (!base.aiFirst) throw new Error("fixture has AI-first questions");
  const statements = base.aiFirst.statements.map((item, index) =>
    index === 0 ? { ...item, sources: null } : item,
  );
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: { ...base, aiFirst: { ...base.aiFirst, statements } },
  });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByText("sourceUnknown")).toBeInTheDocument();
  expect(screen.queryByText("first.sourceExternal")).not.toBeInTheDocument();
});

it("says some figures are estimates only when the aggregate marks them", () => {
  const base = executiveAiFixtureData();
  hook.mockReturnValue({ isPending: false, isError: false, data: base });
  const { unmount } = render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.queryByText("executive.ai.estimateNote")).not.toBeInTheDocument();
  unmount();
  hook.mockReturnValue({ isPending: false, isError: false, data: { ...base, isEstimate: true } });
  render(<BettyExecutiveAiFirst country="SG" tabs={null} />);
  expect(screen.getByText("executive.ai.estimateNote")).toBeInTheDocument();
});
