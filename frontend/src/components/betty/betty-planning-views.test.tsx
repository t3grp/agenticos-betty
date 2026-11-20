import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { BettyScenario } from "./betty-scenario";
import { BettyAutomation } from "./betty-automation";
import { BettyJtbd } from "./betty-jtbd";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  window.localStorage.clear();
  hook.mockReturnValue({ isPending: false, isError: false, data: planningFixtureData() });
});
describe("dedicated planning views", () => {
  it("renders Scenario mission control with browser-local drafts", () => {
    render(<BettyScenario />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.scenario");
    expect(screen.getByText("missionControl.title")).toBeInTheDocument();
    expect(screen.getByText("missionControl.programmeNote")).toBeInTheDocument();
    expect(screen.getByText("drafts.title")).toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
    expect(screen.getByText("drafts.pending")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(screen.getByText("Draft 1")).toBeInTheDocument();
    expect(screen.queryByText("drafts.empty")).not.toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("scenario", { country: "SG", sector: "all" });
  });
  it("deletes a saved scenario draft", () => {
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(screen.getByText("Draft 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.delete" }));
    expect(screen.queryByText("Draft 1")).not.toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
  });
  it("renders Automation lever owners as pending for every lever", () => {
    render(<BettyAutomation />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.automation");
    expect(screen.getByText("panels.leverOwners")).toBeInTheDocument();
    const owners = within(screen.getByLabelText("panels.leverOwners"));
    for (const lever of ["build", "buy", "borrow", "rent", "bot"])
      expect(owners.getByText(`labels.${lever}`)).toBeInTheDocument();
    expect(owners.getAllByText("unavailable")).toHaveLength(5);
    expect(owners.getByText("owners.pending")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("automation", { country: "SG", sector: "all" });
  });
  it("renders JTBD per-country sections for the page country, cross-country pending", () => {
    render(<BettyJtbd />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.jtbd");
    expect(screen.getByText("jtbdCountries.title")).toBeInTheDocument();
    const countries = within(screen.getByLabelText("jtbdCountries.title"));
    expect(countries.getByText("SG")).toBeInTheDocument();
    expect(countries.getByText("Synthetic growth")).toBeInTheDocument();
    expect(countries.getByText("jtbdCountries.pending")).toBeInTheDocument();
    expect(screen.getByText("excluded")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("jtbd", { country: "SG", sector: "all" });
  });
});
