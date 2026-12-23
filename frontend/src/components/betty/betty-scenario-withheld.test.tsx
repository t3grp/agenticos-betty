import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { createScenarioDraft, emptyPlanning } from "@/lib/betty/planning";
import { BettyScenario } from "./betty-scenario";

const POLICY = "Unavailable under disclosure policy";
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({
  useBettyPlanning: () => ({ isPending: false, isError: false, data: emptyPlanning() }),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));

const open = (tab: string) => {
  state.scope = `country=SG&sector=all&tab=${tab}`;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyScenario />
    </NextIntlClientProvider>,
  );
};

beforeEach(() => window.localStorage.clear());

it("names the policy, not missing country data, on each empty Scenario panel", () => {
  const { container } = open("programme");
  expect(screen.getAllByText(POLICY).length).toBeGreaterThan(1);
  expect(container).not.toHaveTextContent(/can be shown for this country|for this scope/i);
  expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
});

it("hides the simulator controls that have nothing to move", () => {
  open("headcount-model");
  expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByText("Your scenario mix")).not.toBeInTheDocument();
  expect(screen.queryByText(/simulator below/)).not.toBeInTheDocument();
});

it("lists drafts saved earlier by name, and can only delete them", () => {
  const draft = createScenarioDraft({
    name: "Synthetic draft",
    country: "SG",
    snapshot: null,
    mix: { build: 40, buy: 30, borrow: 10, rent: 10, bot: 10 },
    joiners: 4321,
    assumptions: {
      country: "SG",
      horizon: "12 months",
      attrition: 0,
      leadTime: 0,
      confidence: "Medium",
    },
  });
  window.localStorage.setItem("betty-scenario-drafts", JSON.stringify([draft]));
  const { container } = open("programme");
  expect(container).not.toHaveTextContent(/4,?321/);
  fireEvent.click(screen.getByRole("button", { name: "Delete draft Synthetic draft" }));
  expect(screen.queryByText("Synthetic draft")).not.toBeInTheDocument();
  expect(window.localStorage.getItem("betty-scenario-drafts")).toBe("[]");
});
