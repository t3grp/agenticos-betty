import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlanningData, planningMix } from "@/lib/betty/planning";
import { planningJoiners } from "@/lib/betty/planning-derived";
import {
  planningFixtureData,
  planningFixtureRows,
  withheldPlanningFixtureRows,
} from "@/lib/betty/planning-fixtures";
import { BettyScenario } from "./betty-scenario";
import { BettyAutomation } from "./betty-automation";
import { BettyJtbd } from "./betty-jtbd";
import { BettyPlanningPanel } from "./betty-planning-panel";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-planning", () => ({ useBettyPlanning: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useLocale: () => "en-US",
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    key === "scenario.draftName" ? `Draft ${values?.number}` : key,
}));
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
    state.scope += "&tab=lever-owners";
    render(<BettyAutomation />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("titles.automation");
    expect(screen.getByLabelText("joiners")).toHaveAttribute("step", "120");
    fireEvent.change(screen.getByLabelText("joiners"), { target: { value: "120" } });
    expect(within(screen.getByLabelText("panels.inflow")).getByText("48")).toBeInTheDocument();
    const flow = screen.getByText("panels.joinerFlow", { selector: "h2" });
    expect(flow.parentElement).toHaveTextContent("48");
    const owners = within(screen.getByLabelText("panels.leverOwners"));
    for (const lever of ["build", "buy", "borrow", "rent", "bot"])
      expect(owners.getByText(`labels.${lever}`)).toBeInTheDocument();
    expect(owners.getAllByText("unavailable")).toHaveLength(5);
    expect(owners.getByText("owners.pending")).toBeInTheDocument();
    expect(owners.getByText("48")).toBeInTheDocument();
    expect(owners.getByText("40.0%")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("automation", { country: "SG", sector: "all" });
  });
  it("omits both joiner views, shares, width styles and controls for an unsafe plan", () => {
    state.scope += "&tab=lever-owners";
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildPlanningData(withheldPlanningFixtureRows(), "SG"),
    });
    render(<BettyAutomation />);
    expect(screen.queryByLabelText("joiners")).toBeNull();
    for (const key of ["leverMix", "leverOwners", "inflow", "joinerFlow"]) {
      const panel = screen.getByText(`panels.${key}`, { selector: "h2" }).parentElement!;
      expect(panel).not.toHaveTextContent(/[0-9%]/);
      expect(panel.querySelector("[style]")).toBeNull();
    }
    expect(screen.getByLabelText("panels.outflow")).toHaveTextContent("70.0%");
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

  it("saves the simulator values the user edited, not the imported starting point", () => {
    const imported = planningMix(planningFixtureData());
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.headcount-model" }));
    fireEvent.change(screen.getAllByRole("slider")[0]!, { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("attritionInput"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("leadTime"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("horizon"), { target: { value: "24 months" } });
    fireEvent.change(screen.getByLabelText("confidence"), { target: { value: "Low" } });
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    const [draft] = storedDrafts();
    expect(draft?.mix?.build).toBe(60);
    expect(draft?.mix).not.toEqual(imported);
    expect(Object.values(draft?.mix ?? {}).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(draft?.assumptions).toMatchObject({
      country: "SG",
      horizon: "24 months",
      attrition: 7,
      leadTime: 3,
      confidence: "Low",
    });
    expect(draft?.joiners).toBe(planningJoiners(planningFixtureData()));
  });
  it("saves the imported values when nothing was edited", () => {
    render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    const [draft] = storedDrafts();
    expect(draft?.mix).toEqual(planningMix(planningFixtureData()));
    expect(draft?.assumptions).toMatchObject({ horizon: "12 months", confidence: "Medium" });
  });
  it("labels a pooled bucket as the tail when its source name says what remains, and as pooled otherwise", () => {
    const row = (key: string, label: string) => ({
      key,
      withheld: false,
      values: { label, _pooled: true, value: 3, unit: "count" },
    });
    render(
      <BettyPlanningPanel
        panel={{ id: "p", slice: "s", tabs: [] }}
        rows={[
          row("a", "Other (remaining roles)"),
          row("b", "Remaining"),
          row("c", "Small groups"),
        ]}
      />,
    );
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual([
      "tail",
      "tail",
      "pooled",
    ]);
  });
});

describe("planning view states", () => {
  it("shows loading and no workflow section while the read is pending", () => {
    hook.mockReturnValue({ isPending: true, isError: false, data: undefined });
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("status")).toHaveTextContent("loading");
      expect(screen.queryByText("drafts.title")).not.toBeInTheDocument();
      expect(screen.queryByText("panels.leverOwners")).not.toBeInTheDocument();
      expect(screen.queryByText("jtbdCountries.title")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("shows the load error and no workflow section when the read fails", () => {
    hook.mockReturnValue({ isPending: false, isError: true, data: undefined });
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("alert")).toHaveTextContent("loadError");
      expect(screen.queryByRole("button", { name: "drafts.save" })).not.toBeInTheDocument();
      expect(screen.queryByText("panels.leverOwners")).not.toBeInTheDocument();
      expect(screen.queryByText("jtbdCountries.title")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("says a sector scope has no planning data instead of rendering the sections", () => {
    state.scope = "country=SG&sector=hps";
    for (const view of [
      <BettyScenario key="scenario" />,
      <BettyAutomation key="automation" />,
      <BettyJtbd key="jtbd" />,
    ]) {
      const { unmount } = render(view);
      expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
      expect(screen.queryByText("drafts.title")).not.toBeInTheDocument();
      expect(screen.queryByText("panels.leverOwners")).not.toBeInTheDocument();
      expect(screen.queryByText("jtbdCountries.title")).not.toBeInTheDocument();
      unmount();
    }
  });
  it("renders the empty state and keeps every section honest when nothing was imported", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildPlanningData([], "SG"),
    });
    const scenario = render(<BettyScenario />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.getByText("drafts.empty")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tabs.headcount-model" }));
    expect(screen.getByText("mixUnavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(storedDrafts()[0]).toMatchObject({ mix: null, joiners: null, snapshot: null });
    scenario.unmount();
    state.scope += "&tab=lever-owners";
    const automation = render(<BettyAutomation />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    const owners = within(screen.getByLabelText("panels.leverOwners"));
    expect(owners.getAllByText("unavailable")).toHaveLength(5);
    expect(owners.getByText("owners.pending")).toBeInTheDocument();
    automation.unmount();
    render(<BettyJtbd />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    const countries = within(screen.getByLabelText("jtbdCountries.title"));
    expect(countries.getByText("jtbdCountries.pending")).toBeInTheDocument();
    expect(countries.queryByText("SG")).not.toBeInTheDocument();
  });
  it("never turns a withheld count or lever share into a number", () => {
    const withheld = planningFixtureRows().map((row) =>
      row.slice_key === "leversV2" || row.slice_key === "themeMap" ? { ...row, withheld: true } : row,
    );
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildPlanningData(withheld, "SG"),
    });
    const scenario = render(<BettyScenario />);
    fireEvent.click(screen.getByRole("button", { name: "tabs.headcount-model" }));
    expect(screen.getByText("mixUnavailable")).toBeInTheDocument();
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "drafts.save" }));
    expect(storedDrafts()[0]?.mix).toBeNull();
    scenario.unmount();
    render(<BettyJtbd />);
    const countries = within(screen.getByLabelText("jtbdCountries.title"));
    expect(countries.getAllByText("missing").length).toBeGreaterThan(0);
    expect(countries.queryByText("8")).not.toBeInTheDocument();
  });
});

type StoredDraft = {
  mix: Record<string, number> | null;
  joiners: number | null;
  snapshot: string | null;
  assumptions: Record<string, unknown>;
};

function storedDrafts(): StoredDraft[] {
  return JSON.parse(window.localStorage.getItem("betty-scenario-drafts") ?? "[]") as StoredDraft[];
}
