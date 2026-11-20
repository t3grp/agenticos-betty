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
  render(<BettyExecutiveAiFirst country="SG" />);
  expect(screen.getByRole("status").textContent).toBe("loading");
});

it("shows an alert when the reference data cannot be read", () => {
  hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
  render(<BettyExecutiveAiFirst country="SG" />);
  expect(screen.getByRole("alert").textContent).toBe("loadError");
});

it("shows the unavailable state, not an alert, when the aggregate is not imported", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: null });
  render(<BettyExecutiveAiFirst country="SG" />);
  expect(screen.getByRole("heading", { name: /Not available/ })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("renders the questions with counts, the regional chip and the gap filter", () => {
  hook.mockReturnValue({ isPending: false, isError: false, data: executiveAiFixtureData() });
  render(<BettyExecutiveAiFirst country="SG" />);
  expect(
    screen.getByRole("heading", { name: /AI-first workforce questions/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("Regional (SEA)")).toBeInTheDocument();
  expect(screen.getByText("2")).toBeInTheDocument();
  expect(screen.getByText("1")).toBeInTheDocument();
  expect(screen.getByText("60%")).toBeInTheDocument();
  expect(screen.getByText("Do people understand AI, or just use it?")).toBeInTheDocument();
  expect(screen.getByText("Can people do the hard AI work?")).toBeInTheDocument();
  expect(screen.getByText("Betty AI data gap")).toBeInTheDocument();
  expect(screen.getByText("Confidence 72%")).toBeInTheDocument();
  expect(screen.getAllByText("Internal + external data")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Data gaps" }));
  const list = screen.getByRole("list");
  expect(within(list).queryByText("Do people understand AI, or just use it?")).toBeNull();
  expect(within(list).getByText("Can people do the hard AI work?")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "All 2" }));
  expect(within(list).getByText("Do people understand AI, or just use it?")).toBeInTheDocument();
});
